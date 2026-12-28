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
        identifiers = (
            db.query(models.ProductIdentifier)
            .filter(
                models.ProductIdentifier.identifier_type.in_(("UPC", "EAN", "GTIN")),
                models.ProductIdentifier.normalized_value == normalized,
            )
            .all()
        )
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
    db: Session,
    product: models.Product,
    kind: str,
    value: str | None,
    source: str,
) -> None:
    if not value:
        return
    normalized = normalize_identifier(value)
    if kind in {"GTIN", "UPC", "EAN"} and (
        not normalized.isdigit() or not has_valid_gtin_check_digit(normalized)
    ):
        return
    identifier_query = db.query(models.ProductIdentifier).filter(
        models.ProductIdentifier.normalized_value == normalized,
    )
    if kind in {"GTIN", "UPC", "EAN"}:
        identifier_query = identifier_query.filter(
            models.ProductIdentifier.identifier_type.in_({"GTIN", "UPC", "EAN"})
        )
    else:
        identifier_query = identifier_query.filter(models.ProductIdentifier.identifier_type == kind)
    existing = identifier_query.first()
    if existing:
        if kind in {"GTIN", "UPC", "EAN"} and existing.product_id != product.id:
            raise ValueError(
                "Product identifier is already assigned to a different catalogue product."
            )
        return
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type=kind,
            identifier_value=value.strip(),
            normalized_value=normalized,
            source=source,
        )
    )


def _find_offer(
    db: Session,
    retailer_id: int,
    item: RakutenProduct,
) -> models.RetailerOffer | None:
    """Resolve a retailer listing only when its external ID/SKU identity is consistent."""
    by_external_id = []
    if item.product_id:
        by_external_id = (
            db.query(models.RetailerOffer)
            .filter(
                models.RetailerOffer.retailer_id == retailer_id,
                models.RetailerOffer.external_product_id == item.product_id,
            )
            .all()
        )
    if len(by_external_id) > 1:
        raise ValueError("Retailer external product ID maps to multiple offers.")

    by_sku = []
    if item.sku:
        by_sku = (
            db.query(models.RetailerOffer)
            .filter(
                models.RetailerOffer.retailer_id == retailer_id,
                models.RetailerOffer.retailer_sku == item.sku,
            )
            .all()
        )
    if len(by_sku) > 1:
        raise ValueError(
            "Retailer SKU maps to multiple offers; resolve the duplicate listings first."
        )

    external_offer = by_external_id[0] if by_external_id else None
    sku_offer = by_sku[0] if by_sku else None
    if external_offer and sku_offer and external_offer.id != sku_offer.id:
        raise ValueError("Retailer external product ID and SKU point to different offers.")
    offer = external_offer or sku_offer
    if (
        offer
        and item.product_id
        and offer.external_product_id
        and offer.external_product_id != item.product_id
    ):
        raise ValueError("Retailer SKU is already assigned to a different external product ID.")
    return offer


def _upsert_offer(
    db: Session,
    retailer_id: int,
    product: models.Product,
    item: RakutenProduct,
    offer: models.RetailerOffer | None = None,
) -> models.RetailerOffer:
    if offer is None:
        offer = models.RetailerOffer(
            retailer_id=retailer_id,
            product_id=product.id,
            external_product_id=item.product_id,
            retailer_sku=item.sku or None,
        )
        db.add(offer)
    elif not offer.external_product_id and item.product_id:
        # Enrich an SKU-only legacy listing once the feed supplies its stable ID.
        offer.external_product_id = item.product_id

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
    db: Session,
    offer: models.RetailerOffer,
    retailer_id: int,
    product_id: int,
    item: RakutenProduct,
) -> bool:
    if item.price is None:
        return False
    in_stock = item.availability == "in-stock"
    latest = (
        db.query(models.ProductPrice)
        .filter(
            models.ProductPrice.offer_id == offer.id,
        )
        .order_by(
            models.ProductPrice.recorded_at.desc(),
            models.ProductPrice.id.desc(),
        )
        .first()
    )
    if latest and (
        latest.price == item.price
        and latest.retail_price == item.retail_price
        and latest.currency == item.currency
        and latest.in_stock == in_stock
    ):
        return False
    db.add(
        models.ProductPrice(
            product_id=product_id,
            retailer_id=retailer_id,
            offer_id=offer.id,
            price=item.price,
            retail_price=item.retail_price,
            currency=item.currency,
            product_url=item.buy_url or item.product_url or None,
            in_stock=in_stock,
        )
    )
    return True


def import_rakuten_catalog(
    db: Session,
    catalog: ParsedCatalog,
    retailer_id: int,
) -> dict[str, int | str | bool]:
    """Apply a validated full/delta feed atomically; delta deletions deactivate offers."""
    # Serialize imports for this retailer. PostgreSQL holds this row lock until
    # commit/rollback, so concurrent feeds re-check offers after the prior import.
    retailer = (
        db.query(models.Retailer)
        .filter(models.Retailer.id == retailer_id)
        .with_for_update()
        .first()
    )
    if retailer is None:
        raise ValueError("Retailer does not exist")

    counts: dict[str, int] = {
        "created_products": 0,
        "matched_products": 0,
        "created_offers": 0,
        "updated_offers": 0,
        "price_records": 0,
        "deactivated_offers": 0,
    }

    try:
        for item in catalog.products:
            offer = _find_offer(db, retailer_id, item)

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
            offer = _upsert_offer(db, retailer_id, product, item, before_offer)
            db.flush()
            if before_offer is None:
                counts["created_offers"] += 1
            else:
                counts["updated_offers"] += 1

            if item.upc:
                digits = normalize_identifier(item.upc)
                identifier_kind = {8: "GTIN", 12: "UPC", 13: "EAN", 14: "GTIN"}.get(len(digits))
                if identifier_kind and digits.isdigit() and has_valid_gtin_check_digit(digits):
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

    return {
        **counts,
        "merchant_id": catalog.merchant_id,
        "merchant_name": catalog.merchant_name,
        "is_delta": catalog.is_delta,
        "processed_records": len(catalog.products),
    }
