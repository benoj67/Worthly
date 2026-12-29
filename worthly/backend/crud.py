from datetime import UTC, datetime, timedelta
from typing import Any, cast

from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

import models
import schemas
from identifier_utils import normalize_identifier


def get_affiliate_click_summary(db: Session):
    """Aggregate outbound click activity without exposing visitor-level data."""
    now = datetime.now(UTC)
    since_7_days = now - timedelta(days=7)
    since_30_days = now - timedelta(days=30)

    clicks_7_days = (
        db.query(func.count(models.AffiliateClick.id))
        .filter(models.AffiliateClick.created_at >= since_7_days)
        .scalar()
        or 0
    )
    clicks_30_days = (
        db.query(func.count(models.AffiliateClick.id))
        .filter(models.AffiliateClick.created_at >= since_30_days)
        .scalar()
        or 0
    )

    retailer_rows = (
        db.query(
            models.AffiliateClick.retailer,
            func.count(models.AffiliateClick.id),
        )
        .filter(models.AffiliateClick.created_at >= since_30_days)
        .group_by(models.AffiliateClick.retailer)
        .order_by(func.count(models.AffiliateClick.id).desc())
        .limit(10)
        .all()
    )

    placement_rows = (
        db.query(
            models.AffiliateClick.placement,
            func.count(models.AffiliateClick.id),
        )
        .filter(models.AffiliateClick.created_at >= since_30_days)
        .group_by(models.AffiliateClick.placement)
        .order_by(func.count(models.AffiliateClick.id).desc())
        .all()
    )

    product_rows = (
        db.query(
            models.Product.id,
            models.Product.name,
            func.count(models.AffiliateClick.id),
        )
        .join(
            models.AffiliateClick,
            models.AffiliateClick.product_id == models.Product.id,
        )
        .filter(models.AffiliateClick.created_at >= since_30_days)
        .group_by(
            models.Product.id,
            models.Product.name,
        )
        .order_by(func.count(models.AffiliateClick.id).desc())
        .limit(10)
        .all()
    )

    return {
        "last_7_days": clicks_7_days,
        "last_30_days": clicks_30_days,
        "by_retailer_30_days": [
            {"retailer": retailer, "clicks": count} for retailer, count in retailer_rows
        ],
        "by_placement_30_days": [
            {"placement": placement, "clicks": count} for placement, count in placement_rows
        ],
        "top_products_30_days": [
            {"product_id": product_id, "product_name": name, "clicks": count}
            for product_id, name, count in product_rows
        ],
    }


def record_affiliate_click(db: Session, click: schemas.AffiliateClickCreate):
    if click.product_id is not None and get_product(db, click.product_id) is None:
        return None

    event = models.AffiliateClick(**click.model_dump())
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


def import_ebay_listing(db: Session, listing: schemas.EbayListingImport):
    """Create or refresh one eBay offer and its price history atomically."""
    retailer = (
        db.query(models.Retailer)
        .filter(models.Retailer.name.ilike("eBay Canada"))
        .with_for_update()
        .first()
    )
    if retailer is None:
        retailer = models.Retailer(
            name="eBay Canada",
            website="https://www.ebay.ca",
        )
        db.add(retailer)
        db.flush()

    offer = (
        db.query(models.RetailerOffer)
        .filter(
            models.RetailerOffer.retailer_id == retailer.id,
            models.RetailerOffer.external_product_id == listing.item_id,
        )
        .first()
    )

    matched_by_gtin = None
    if listing.gtin:
        matching_identifiers = (
            db.query(models.ProductIdentifier)
            .filter(
                models.ProductIdentifier.identifier_type.in_({"GTIN", "UPC", "EAN"}),
                models.ProductIdentifier.normalized_value == listing.gtin,
            )
            .all()
        )
        matched_product_ids = {item.product_id for item in matching_identifiers}
        if len(matched_product_ids) > 1:
            raise ValueError("This GTIN is associated with conflicting catalogue products.")
        if matched_product_ids:
            matched_by_gtin = db.get(models.Product, next(iter(matched_product_ids)))

    if offer is not None:
        product = db.query(models.Product).filter(models.Product.id == offer.product_id).first()
        if product is None:
            raise ValueError("The existing eBay listing is linked to a missing product.")
        if matched_by_gtin is not None and matched_by_gtin.id != product.id:
            raise ValueError("The eBay listing GTIN conflicts with its existing product link.")
        if listing.gtin:
            existing_product_gtins = (
                db.query(models.ProductIdentifier)
                .filter(
                    models.ProductIdentifier.product_id == product.id,
                    models.ProductIdentifier.identifier_type.in_({"GTIN", "UPC", "EAN"}),
                )
                .all()
            )
            if any(
                identifier.normalized_value != listing.gtin for identifier in existing_product_gtins
            ):
                raise ValueError(
                    "The eBay listing GTIN conflicts with its existing product identifiers."
                )
        # Keep the canonical product title stable when a seller edits a listing.
        if not product.image_url and listing.image_url:
            product.image_url = listing.image_url
    elif matched_by_gtin is not None:
        # A verified GTIN lets listings from different sellers share one product.
        product = matched_by_gtin
        if not product.image_url and listing.image_url:
            product.image_url = listing.image_url
    else:
        # Never merge marketplace listings on seller-authored titles alone.
        product = models.Product(
            name=listing.title,
            category="Uncategorized",
            image_url=listing.image_url,
        )
        db.add(product)
        db.flush()

    if listing.gtin:
        existing_gtin = (
            db.query(models.ProductIdentifier)
            .filter(
                models.ProductIdentifier.product_id == product.id,
                models.ProductIdentifier.identifier_type.in_({"GTIN", "UPC", "EAN"}),
                models.ProductIdentifier.normalized_value == listing.gtin,
            )
            .first()
        )
        if existing_gtin is None:
            db.add(
                models.ProductIdentifier(
                    product_id=product.id,
                    identifier_type="GTIN",
                    identifier_value=listing.gtin,
                    normalized_value=listing.gtin,
                    source="eBay Browse API",
                )
            )

    if offer is None:
        offer = models.RetailerOffer(
            product_id=product.id,
            retailer_id=retailer.id,
            external_product_id=listing.item_id,
        )
        db.add(offer)
        db.flush()

    offer.product_url = listing.item_url
    offer.buy_url = listing.affiliate_url or listing.item_url
    offer.image_url = listing.image_url
    offer.availability = "in-stock"
    offer.is_active = True
    offer.shipping_information = (
        f"Shipping: {listing.shipping_cost}" if listing.shipping_cost else None
    )
    # Track the latest successful retailer verification separately from price changes.
    offer.source_updated_at = datetime.now(UTC)

    latest_price = (
        db.query(models.ProductPrice)
        .filter(models.ProductPrice.offer_id == offer.id)
        .order_by(
            models.ProductPrice.recorded_at.desc(),
            models.ProductPrice.id.desc(),
        )
        .first()
    )

    price_changed = (
        latest_price is None
        or latest_price.price != listing.price
        or latest_price.currency != listing.currency
        or not latest_price.in_stock
    )
    if price_changed:
        db.add(
            models.ProductPrice(
                product_id=product.id,
                retailer_id=retailer.id,
                offer_id=offer.id,
                price=listing.price,
                currency=listing.currency,
                product_url=listing.item_url,
                in_stock=True,
            )
        )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise

    db.refresh(product)
    db.refresh(offer)
    return {
        "product_id": product.id,
        "offer_id": offer.id,
        "product_name": product.name,
        "created": latest_price is None,
        "price_recorded": price_changed,
    }


def create_product(db: Session, product: schemas.ProductCreate):
    existing_product = (
        db.query(models.Product)
        .filter(
            models.Product.name.ilike(product.name),
            models.Product.brand.ilike(product.brand)
            if product.brand
            else models.Product.brand.is_(None),
            models.Product.model_number.ilike(product.model_number)
            if product.model_number
            else models.Product.model_number.is_(None),
        )
        .first()
    )

    if existing_product:
        return existing_product

    db_product = models.Product(**product.model_dump())

    db.add(db_product)
    db.commit()
    db.refresh(db_product)

    return db_product


def get_products(
    db: Session,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
    category: str | None = None,
    sort_by: str = "name",
) -> list[models.Product]:
    query = db.query(models.Product)

    if search:
        query = query.filter(
            or_(
                models.Product.name.ilike(f"%{search}%"),
                models.Product.brand.ilike(f"%{search}%"),
                models.Product.category.ilike(f"%{search}%"),
                models.Product.model_number.ilike(f"%{search}%"),
            )
        )

    if category:
        query = query.filter(models.Product.category.ilike(category))

    if sort_by == "newest":
        query = query.order_by(models.Product.id.desc())
    elif sort_by == "category":
        query = query.order_by(models.Product.category, models.Product.name, models.Product.id)
    else:
        query = query.order_by(models.Product.name, models.Product.id)

    return query.offset(offset).limit(limit).all()


def search_catalogue_offers(
    db: Session,
    search: str,
    limit: int = 50,
    offset: int = 0,
    sort_by: str = "bestMatch",
) -> list[dict[str, Any]]:
    """Search current in-stock offers already imported from connected retailer feeds."""
    query_text = " ".join(search.split())
    if len(query_text) < 2:
        return []

    price = models.ProductPrice
    newer_price = aliased(models.ProductPrice)
    same_listing = or_(
        and_(price.offer_id.isnot(None), newer_price.offer_id == price.offer_id),
        and_(
            price.offer_id.is_(None),
            newer_price.offer_id.is_(None),
            newer_price.product_id == price.product_id,
            newer_price.retailer_id == price.retailer_id,
        ),
    )
    newer_exists = (
        db.query(newer_price.id)
        .filter(
            same_listing,
            or_(
                newer_price.recorded_at > price.recorded_at,
                and_(
                    newer_price.recorded_at == price.recorded_at,
                    newer_price.id > price.id,
                ),
            ),
        )
        .exists()
    )

    query = (
        db.query(
            price.id.label("price_id"),
            price.product_id,
            price.price,
            price.currency,
            price.recorded_at,
            models.Product.name.label("product_name"),
            models.Product.brand,
            models.Retailer.name.label("retailer_name"),
            models.RetailerOffer.buy_url,
            models.RetailerOffer.product_url.label("offer_product_url"),
            models.RetailerOffer.image_url.label("offer_image_url"),
            models.RetailerOffer.shipping_information,
            models.RetailerOffer.availability,
            models.RetailerOffer.source_updated_at,
            models.Product.image_url.label("product_image_url"),
        )
        .join(
            models.Product,
            models.Product.id == price.product_id,
        )
        .join(
            models.Retailer,
            models.Retailer.id == price.retailer_id,
        )
        .outerjoin(
            models.RetailerOffer,
            models.RetailerOffer.id == price.offer_id,
        )
        .filter(
            or_(
                models.Product.name.ilike(f"%{query_text}%"),
                models.Product.brand.ilike(f"%{query_text}%"),
                models.Product.model_number.ilike(f"%{query_text}%"),
                models.Product.category.ilike(f"%{query_text}%"),
            ),
            price.in_stock.is_(True),
            or_(price.offer_id.is_(None), models.RetailerOffer.is_active.is_(True)),
            ~newer_exists,
        )
    )

    if sort_by == "price":
        query = query.order_by(price.currency.asc(), price.price.asc(), price.id.asc())
    elif sort_by == "newest":
        query = query.order_by(price.recorded_at.desc(), price.id.desc())
    else:
        query = query.order_by(
            models.Product.name.asc(), models.Retailer.name.asc(), price.price.asc()
        )

    rows = cast(list[Any], query.offset(offset).limit(limit).all())
    return [
        {
            "id": row.price_id,
            "product_id": row.product_id,
            "title": row.product_name,
            "brand": row.brand,
            "retailer": row.retailer_name,
            "price": float(row.price),
            "currency": row.currency,
            "image_url": row.offer_image_url or row.product_image_url,
            "item_url": row.buy_url or row.offer_product_url,
            "shipping_information": row.shipping_information,
            "availability": row.availability,
            "recorded_at": row.recorded_at.isoformat() if row.recorded_at else None,
            "source_updated_at": (
                row.source_updated_at.isoformat() if row.source_updated_at else None
            ),
            "source": "Worthly retailer catalogue",
        }
        for row in rows
    ]


def get_product_categories(db: Session):
    return [
        row[0]
        for row in db.query(models.Product.category)
        .filter(models.Product.category.isnot(None))
        .distinct()
        .order_by(models.Product.category)
        .all()
    ]


def get_product(db: Session, product_id: int):
    return db.query(models.Product).filter(models.Product.id == product_id).first()


def create_retailer(db: Session, retailer: schemas.RetailerCreate):
    existing = db.query(models.Retailer).filter(models.Retailer.name.ilike(retailer.name)).first()

    if existing:
        return existing

    db_retailer = models.Retailer(**retailer.model_dump())

    db.add(db_retailer)
    db.commit()
    db.refresh(db_retailer)

    return db_retailer


def get_retailers(db: Session):
    return db.query(models.Retailer).order_by(models.Retailer.name).all()


def create_product_price(
    db: Session,
    price: schemas.ProductPriceCreate,
):
    product = db.query(models.Product).filter(models.Product.id == price.product_id).first()

    retailer = db.query(models.Retailer).filter(models.Retailer.id == price.retailer_id).first()

    if not product or not retailer:
        return None

    latest_price = (
        db.query(models.ProductPrice)
        .filter(
            models.ProductPrice.product_id == price.product_id,
            models.ProductPrice.retailer_id == price.retailer_id,
        )
        .order_by(
            models.ProductPrice.recorded_at.desc(),
            models.ProductPrice.id.desc(),
        )
        .first()
    )

    if (
        latest_price
        and latest_price.price == price.price
        and latest_price.currency == price.currency
        and latest_price.in_stock == price.in_stock
    ):
        return latest_price

    db_price = models.ProductPrice(**price.model_dump())

    db.add(db_price)
    db.commit()
    db.refresh(db_price)

    return db_price


def get_product_prices(db: Session, product_id: int):
    return (
        db.query(models.ProductPrice)
        .filter(models.ProductPrice.product_id == product_id)
        .order_by(models.ProductPrice.recorded_at.asc())
        .all()
    )


def compare_product_prices(db: Session, product_id: int):
    """Return only the newest in-stock price for each active offer/listing."""
    price = models.ProductPrice
    newer_price = aliased(models.ProductPrice)

    same_listing = or_(
        and_(
            price.offer_id.isnot(None),
            newer_price.offer_id == price.offer_id,
        ),
        and_(
            price.offer_id.is_(None),
            newer_price.offer_id.is_(None),
            newer_price.product_id == price.product_id,
            newer_price.retailer_id == price.retailer_id,
        ),
    )
    newer_record_exists = (
        db.query(newer_price.id)
        .filter(
            same_listing,
            or_(
                newer_price.recorded_at > price.recorded_at,
                and_(
                    newer_price.recorded_at == price.recorded_at,
                    newer_price.id > price.id,
                ),
            ),
        )
        .exists()
    )

    return (
        db.query(
            price,
            models.Retailer.name.label("retailer_name"),
            models.RetailerOffer.buy_url.label("buy_url"),
            models.RetailerOffer.shipping_information.label("shipping_information"),
            models.RetailerOffer.availability.label("availability"),
        )
        .join(
            models.Retailer,
            price.retailer_id == models.Retailer.id,
        )
        .outerjoin(
            models.RetailerOffer,
            price.offer_id == models.RetailerOffer.id,
        )
        .filter(
            price.product_id == product_id,
            price.in_stock.is_(True),
            or_(
                price.offer_id.is_(None),
                models.RetailerOffer.is_active.is_(True),
            ),
            ~newer_record_exists,
        )
        .order_by(price.currency.asc(), price.price.asc(), price.id.asc())
        .all()
    )


def get_product_price_analytics(db: Session, product_id: int):
    # Keep averages and deal-score inputs in one currency.
    prices = (
        db.query(
            func.count(models.ProductPrice.id).label("price_count"),
            func.avg(models.ProductPrice.price).label("average_price"),
            func.min(models.ProductPrice.price).label("lowest_price"),
            func.max(models.ProductPrice.price).label("highest_price"),
        )
        .filter(
            models.ProductPrice.product_id == product_id,
            models.ProductPrice.currency == "CAD",
        )
        .first()
    )

    latest_price = (
        db.query(models.ProductPrice)
        .filter(
            models.ProductPrice.product_id == product_id,
            models.ProductPrice.currency == "CAD",
        )
        .order_by(
            models.ProductPrice.recorded_at.desc(),
            models.ProductPrice.id.desc(),
        )
        .first()
    )

    # A most-recent observation that is out of stock is not a current
    # purchasable price. Keep it in historical statistics, but do not expose
    # it as the current price or use it to calculate an actionable deal score.
    return {
        "price_count": prices.price_count if prices is not None else 0,
        "current_price": (
            latest_price.price if latest_price is not None and latest_price.in_stock else None
        ),
        "average_price": prices.average_price if prices is not None else None,
        "lowest_price": prices.lowest_price if prices is not None else None,
        "highest_price": prices.highest_price if prices is not None else None,
    }


def get_product_deal_score(db: Session, product_id: int):
    analytics = get_product_price_analytics(db, product_id)

    current = analytics["current_price"]
    average = analytics["average_price"]
    lowest = analytics["lowest_price"]

    if current is None or average is None or lowest is None:
        return None

    if average <= 0:
        return None

    discount_from_average = ((float(average) - float(current)) / float(average)) * 100

    distance_from_lowest = (
        ((float(current) - float(lowest)) / float(lowest)) * 100 if lowest > 0 else 0
    )

    score = 50 + (discount_from_average * 5)

    if distance_from_lowest <= 2:
        score += 15
    elif distance_from_lowest <= 5:
        score += 10
    elif distance_from_lowest <= 10:
        score += 5

    score = max(0, min(100, round(score)))

    return {
        "product_id": product_id,
        "deal_score": score,
        "current_price": current,
        "average_price": average,
        "lowest_price": lowest,
        "discount_from_average_percent": round(discount_from_average, 2),
        "distance_from_lowest_percent": round(distance_from_lowest, 2),
    }


def get_product_identifiers(db: Session, product_id: int):
    return (
        db.query(models.ProductIdentifier)
        .filter(models.ProductIdentifier.product_id == product_id)
        .order_by(
            models.ProductIdentifier.identifier_type,
            models.ProductIdentifier.normalized_value,
        )
        .all()
    )


def create_product_identifier(
    db: Session,
    product_id: int,
    identifier: schemas.ProductIdentifierCreate,
):
    product = get_product(db, product_id)
    if product is None:
        return None

    normalized_value = normalize_identifier(identifier.identifier_value)

    existing_for_product = (
        db.query(models.ProductIdentifier)
        .filter(
            models.ProductIdentifier.product_id == product_id,
            models.ProductIdentifier.identifier_type == identifier.identifier_type,
            models.ProductIdentifier.normalized_value == normalized_value,
        )
        .first()
    )
    if existing_for_product:
        return existing_for_product

    gtin_family_types = {"GTIN", "UPC", "EAN"}
    if identifier.identifier_type in gtin_family_types:
        existing_family_identifier = (
            db.query(models.ProductIdentifier)
            .filter(
                models.ProductIdentifier.identifier_type.in_(gtin_family_types),
                models.ProductIdentifier.normalized_value == normalized_value,
            )
            .first()
        )
        if existing_family_identifier:
            # UPC, EAN, and GTIN are formats in one global identifier family.
            # Reuse the existing record for the same product, but never link
            # the same physical identifier to a different catalogue product.
            return (
                existing_family_identifier
                if existing_family_identifier.product_id == product_id
                else None
            )

    elif identifier.identifier_type in {"ASIN", "ISBN"}:
        existing_global = (
            db.query(models.ProductIdentifier)
            .filter(
                models.ProductIdentifier.identifier_type == identifier.identifier_type,
                models.ProductIdentifier.normalized_value == normalized_value,
            )
            .first()
        )
        if existing_global:
            return None

    db_identifier = models.ProductIdentifier(
        product_id=product_id,
        identifier_type=identifier.identifier_type,
        identifier_value=identifier.identifier_value.strip(),
        normalized_value=normalized_value,
        source=identifier.source,
    )
    db.add(db_identifier)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return None

    db.refresh(db_identifier)
    return db_identifier


def get_catalogue_duplicate_candidates(
    db: Session, limit: int = 100
) -> dict[str, Any]:
    """Find conservative exact-name/brand candidates for manual review only."""
    products = cast(
        list[models.Product],
        db.query(models.Product).order_by(models.Product.id.asc()).all(),
    )
    groups: dict[tuple[str, str, str], list[models.Product]] = {}

    def key_part(value: str | None) -> str:
        return " ".join((value or "").casefold().split())

    for product in products:
        name = key_part(product.name)
        brand = key_part(product.brand)
        model_number = key_part(product.model_number)
        # Require a name and brand. Without both, a candidate group is too
        # weak to be useful and risks suggesting unrelated products.
        if not name or not brand:
            continue
        key = (brand, name, model_number)
        groups.setdefault(key, []).append(product)

    candidates: list[dict[str, Any]] = []
    for (_brand, _name, model_number), matches in groups.items():
        if len(matches) < 2:
            continue
        candidates.append(
            {
                "match_type": "brand_name_model" if model_number else "brand_name",
                "confidence": "high" if model_number else "review",
                "reason": (
                    "Same normalized brand, product name, and model number."
                    if model_number
                    else "Same normalized brand and product name; model numbers are missing."
                ),
                "products": [
                    {
                        "id": item.id,
                        "name": item.name,
                        "brand": item.brand,
                        "model_number": item.model_number,
                        "category": item.category,
                        "image_url": item.image_url,
                    }
                    for item in matches
                ],
            }
        )

    candidates.sort(
        key=lambda group: (
            0 if group["confidence"] == "high" else 1,
            group["products"][0]["id"],
        )
    )
    return {
        "candidate_groups": candidates[:limit],
        "total_candidate_groups": len(candidates),
        "automatic_merging": False,
    }


def get_catalogue_health(
    db: Session, stale_days: int = 7
) -> dict[str, Any]:
    """Return aggregate catalogue quality and freshness metrics."""
    cutoff = datetime.now(UTC) - timedelta(days=stale_days)

    products_missing_identifiers = (
        db.query(func.count(models.Product.id))
        .filter(
            ~db.query(models.ProductIdentifier.id)
            .filter(models.ProductIdentifier.product_id == models.Product.id)
            .exists()
        )
        .scalar()
        or 0
    )

    latest_prices = (
        db.query(
            models.ProductPrice.product_id.label("product_id"),
            func.max(models.ProductPrice.recorded_at).label("latest_recorded_at"),
        )
        .group_by(models.ProductPrice.product_id)
        .subquery()
    )

    stale_products = (
        db.query(func.count(latest_prices.c.product_id))
        .filter(latest_prices.c.latest_recorded_at < cutoff)
        .scalar()
        or 0
    )

    return {
        "products": db.query(func.count(models.Product.id)).scalar() or 0,
        "retailers": db.query(func.count(models.Retailer.id)).scalar() or 0,
        "active_offers": (
            db.query(func.count(models.RetailerOffer.id))
            .filter(models.RetailerOffer.is_active.is_(True))
            .scalar()
            or 0
        ),
        "inactive_offers": (
            db.query(func.count(models.RetailerOffer.id))
            .filter(models.RetailerOffer.is_active.is_(False))
            .scalar()
            or 0
        ),
        "price_records": db.query(func.count(models.ProductPrice.id)).scalar() or 0,
        "products_missing_images": (
            db.query(func.count(models.Product.id))
            .filter(
                (models.Product.image_url.is_(None)) | (func.trim(models.Product.image_url) == "")
            )
            .scalar()
            or 0
        ),
        "products_missing_identifiers": products_missing_identifiers,
        "products_with_stale_prices_7d": stale_products,
        "latest_price_at": db.query(func.max(models.ProductPrice.recorded_at)).scalar(),
        "latest_offer_update_at": db.query(func.max(models.RetailerOffer.updated_at)).scalar(),
    }
