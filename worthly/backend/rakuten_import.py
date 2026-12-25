"""Transactional import of validated Rakuten catalogue records into Worthly."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

import models
from identifier_utils import has_valid_gtin_check_digit, normalize_identifier
from rakuten_feed import ParsedCatalog, RakutenProduct


def _find_product(db: Session, item: RakutenProduct) -> models.Product | None:
    if item.upc:
        normalized = normalize_identifier(item.upc)
        # Retailer feeds are external data. Never use an unchecked UPC/EAN as
        # a global product key: a typo could silently join unrelated products.
        if not normalized.isdigit() or not has_valid_gtin_check_digit(normalized):
            normalized = None
        identifiers = db.query(models.ProductIdentifier).filter(
            models.ProductIdentifier.identifier_type.in_(("UPC", "EAN", "GTIN")),
            models.ProductIdentifier.normalized_value == normalized,
        ).all()
        product_ids = {identifier.product_id for identifier in identifiers}
        # A cross-type identifier collision is ambiguous; never pick an
        # arbitrary product and attach another retailer's offer to it.
        if len(product_ids) == 1:
            return db.get(models.Product, next(iter(product_ids)))
        if len(product_ids) > 1:
            return None

    # MPNs are not globally unique across manufacturers. Only use an MPN
    # when both records provide a brand and those brands match. Even then,
    # match only when the brand+MPN pair identifies exactly one product.
    if item.manufacturer_part_number and item.brand and item.brand.strip():
        query = db.query(models.ProductIdentifier).filter(
            models.ProductIdentifier.identifier_type == "MPN",
            models.ProductIdentifier.normalized_value
            == normalize_identifier(item.manufacturer_part_number),
        )
        candidates = query.all()
        incoming_brand = item.brand.strip().casefold()
        matching_product_ids = set()
        for identifier in candidates:
            candidate = db.get(models.Product, identifier.product_id)
            candidate_brand = (candidate.brand or "").strip().casefold() if candidate else ""
            if candidate and candidate_brand and candidate_brand == incoming_brand:
                matching_product_ids.add(candidate.id)
        if len(matching_product_ids) == 1:
            return db.get(models.Product, next(iter(matching_product_ids)))
    return None


def _save_identifier(
    db: Session, product: models.Product, kind: str, value: str | None, source: str,
) -> None:
    if not value:
        return
    normalized = normalize_identifier(value)
    if kind in {"GTIN", "UPC", "EAN"} and (
        not normalized.isdigit() or not has_valid_gtin_check_digit(normalized)
    ):
        return
    existing = db.query(models.ProductIdentifier).filter(
        models.ProductIdentifier.identifier_type == kind,
        models.ProductIdentifier.normalized_value == normalized,
    ).first()
    if existing:
        return
    db.add(models.ProductIdentifier(
        product_id=product.id,
        identifier_type=kind,
        identifier_value=value.strip(),
        normalized_value=normalized,
        source=source,
    ))


def _upsert_offer(
    db: Session, retailer_id: int, product: models.Product, item: RakutenProduct,
) -> models.RetailerOffer:
    offer = None
    if item.product_id:
        offer = db.query(models.RetailerOffer).filter(
            models.RetailerOffer.retailer_id == retailer_id,
            models.RetailerOffer.external_product_id == item.product_id,
        ).first()
    if offer is None and item.sku:
        offer = db.query(models.RetailerOffer).filter(
            models.RetailerOffer.retailer_id == retailer_id,
            models.RetailerOffer.retailer_sku == item.sku,
        ).first()

    if offer is None:
        offer = models.RetailerOffer(
            retailer_id=retailer_id,
            product_id=product.id,
            external_product_id=item.product_id,
            retailer_sku=item.sku or None,
        )
        db.add(offer)

    offer.product_id = product.id
    offer.retailer_sku = item.sku or None
    offer.product_url = item.product_url or None
    offer.buy_url = item.buy_url
    offer.image_url = item.image_url or None
    offer.shipping_information = None
    offer.availability = item.availability
    offer.is_active = True
    offer.source_updated_at = datetime.now(timezone.utc)
    return offer


def _record_price(
    db: Session, offer: models.RetailerOffer, retailer_id: int, product_id: int,
    item: RakutenProduct,
) -> bool:
    if item.price is None:
        return False
    in_stock = item.availability == "in-stock"
    latest = db.query(models.ProductPrice).filter(
        models.ProductPrice.offer_id == offer.id,
    ).order_by(
        models.ProductPrice.recorded_at.desc(),
        models.ProductPrice.id.desc(),
    ).first()
    if latest and (
        latest.price == item.price
        and latest.retail_price == item.retail_price
        and latest.currency == item.currency
        and latest.in_stock == in_stock
    ):
        return False
    db.add(models.ProductPrice(
        product_id=product_id,
        retailer_id=retailer_id,
        offer_id=offer.id,
        price=item.price,
        retail_price=item.retail_price,
        currency=item.currency,
        product_url=item.buy_url or item.product_url or None,
        in_stock=in_stock,
    ))
    return True


def import_rakuten_catalog(
    db: Session, catalog: ParsedCatalog, retailer_id: int,
) -> dict[str, int | str | bool]:
    """Apply a validated full/delta feed atomically; delta deletions deactivate offers."""
    retailer = db.get(models.Retailer, retailer_id)
    if retailer is None:
        raise ValueError("Retailer does not exist")

    counts = {"created_products": 0, "matched_products": 0, "created_offers": 0,
              "updated_offers": 0, "price_records": 0, "deactivated_offers": 0,
}

    try:
        for item in catalog.products:
            offer = None
            if item.product_id:
                offer = db.query(models.RetailerOffer).filter(
                    models.RetailerOffer.retailer_id == retailer_id,
                    models.RetailerOffer.external_product_id == item.product_id,
                ).first()

            if offer is None and item.sku:
                offer = db.query(models.RetailerOffer).filter(
                    models.RetailerOffer.retailer_id == retailer_id,
                    models.RetailerOffer.retailer_sku == item.sku,
                ).first()

            if catalog.is_delta and item.modification == "D":
                if offer and offer.is_active:
                    offer.is_active = False
                    offer.source_updated_at = datetime.now(timezone.utc)
                    counts["deactivated_offers"] += 1
                continue

            product = _find_product(db, item)
            if product:
                counts["matched_products"] += 1
                if not product.image_url and item.image_url:
                    product.image_url = item.image_url
            else:
                product = models.Product(
                    name=item.name[:255] or "Unnamed product",
                    brand=(item.brand or "")[:100] or None,
                    category=(item.category or "Uncategorized")[:100],
                    description=item.description,
                    model_number=(item.manufacturer_part_number or "")[:100] or None,
                    image_url=item.image_url or None,
                )
                db.add(product)
                db.flush()
                counts["created_products"] += 1

            db.flush()
            before_offer = offer
            if before_offer is not None and before_offer.product_id != product.id:
                raise ValueError(
                    "Retailer offer identity conflicts with its matched product; "
                    "review the UPC/MPN mapping before importing."
                )
            offer = _upsert_offer(db, retailer_id, product, item)
            db.flush()
            if before_offer is None:
                counts["created_offers"] += 1
            else:
                counts["updated_offers"] += 1

            if item.upc:
                digits = normalize_identifier(item.upc)
                identifier_kind = {8: "GTIN", 12: "UPC", 13: "EAN", 14: "GTIN"}.get(len(digits))
                if (
                    identifier_kind
                    and digits.isdigit()
                    and has_valid_gtin_check_digit(digits)
                ):
                    _save_identifier(db, product, identifier_kind, item.upc, "rakuten")
            if item.manufacturer_part_number:
                _save_identifier(db, product, "MPN", item.manufacturer_part_number, "rakuten")
            db.flush()

            if _record_price(db, offer, retailer_id, product.id, item):
                counts["price_records"] += 1

        db.commit()
    except Exception:
        db.rollback()
        raise

    counts["merchant_id"] = catalog.merchant_id
    counts["merchant_name"] = catalog.merchant_name
    counts["is_delta"] = catalog.is_delta
    counts["processed_records"] = len(catalog.products)
    return counts
