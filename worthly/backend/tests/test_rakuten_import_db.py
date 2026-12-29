# pyright: reportPrivateUsage=false
import os
from collections.abc import Iterator
from decimal import Decimal
from typing import Any

# The production database module requires a URL at import time. Tests create
# their own isolated SQLite engine, so provide a harmless default for imports.
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

import models
from database import Base
from identifier_utils import normalize_identifier
from rakuten_feed import ParsedCatalog, RakutenProduct
from rakuten_import import import_rakuten_catalog


@pytest.fixture
def db() -> Iterator[Session]:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine)
    session: Session = session_factory()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture
def retailer(db: Session) -> models.Retailer:
    value = models.Retailer(name="Example Merchant", website="https://example.com")
    db.add(value)
    db.commit()
    return value


def product_record(**overrides: Any) -> RakutenProduct:
    values: dict[str, Any] = {
        "product_id": "merchant-product-1",
        "name": "Example Laptop",
        "sku": "SKU-1",
        "category": "Computers",
        "product_url": "https://example.com/product",
        "image_url": "https://example.com/image.jpg",
        "buy_url": "https://click.example/product",
        "description": "Example laptop",
        "price": Decimal("899.99"),
        "retail_price": Decimal("999.99"),
        "brand": "Example Brand",
        "manufacturer_part_number": "MODEL-1",
        "availability": "in-stock",
        "upc": "012345678905",
        "currency": "CAD",
        "attributes": (),
        "modification": None,
    }
    values.update(overrides)
    return RakutenProduct(**values)


def catalog(*items: RakutenProduct, is_delta: bool = False) -> ParsedCatalog:
    return ParsedCatalog(
        merchant_id="12345",
        merchant_name="Example Merchant",
        generated_at="2026-12-21T00:00:00Z",
        products=tuple(items),
        declared_product_count=len(items),
        is_delta=is_delta,
    )


def test_import_creates_product_offer_identifier_and_price(db: Session, retailer: models.Retailer):
    result = import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    product = db.query(models.Product).one()
    offer = db.query(models.RetailerOffer).one()
    price = db.query(models.ProductPrice).one()
    identifier = db.query(models.ProductIdentifier).filter_by(identifier_type="UPC").one()

    assert result["created_products"] == 1
    assert result["created_offers"] == 1
    assert result["price_records"] == 1
    assert product.name == "Example Laptop"
    assert product.image_url == "https://example.com/image.jpg"
    assert offer.product_id == product.id
    assert offer.buy_url == "https://click.example/product"
    assert price.offer_id == offer.id
    assert price.price == Decimal("899.99")
    assert identifier.normalized_value == "012345678905"


def test_reimport_does_not_duplicate_offer_or_unchanged_price(
    db: Session, retailer: models.Retailer
):
    item = product_record()
    import_rakuten_catalog(db, catalog(item), retailer.id)

    result = import_rakuten_catalog(db, catalog(item), retailer.id)

    assert db.query(models.Product).count() == 1
    assert db.query(models.RetailerOffer).count() == 1
    assert db.query(models.ProductPrice).count() == 1
    assert result["matched_products"] == 1
    assert result["updated_offers"] == 1
    assert result["price_records"] == 0


def test_changed_price_adds_history_without_new_offer(db: Session, retailer: models.Retailer):
    import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    changed = product_record(price=Decimal("849.99"))
    result = import_rakuten_catalog(db, catalog(changed), retailer.id)

    prices = db.query(models.ProductPrice).order_by(models.ProductPrice.id).all()
    assert len(prices) == 2
    assert prices[-1].price == Decimal("849.99")
    assert db.query(models.RetailerOffer).count() == 1
    assert result["price_records"] == 1


def test_delta_delete_deactivates_offer_without_deleting_history(
    db: Session, retailer: models.Retailer
):
    import_rakuten_catalog(db, catalog(product_record()), retailer.id)
    offer = db.query(models.RetailerOffer).one()
    offer.is_active = True
    db.commit()

    deletion = product_record(price=None, retail_price=None, modification="D")
    result = import_rakuten_catalog(db, catalog(deletion, is_delta=True), retailer.id)

    offer = db.query(models.RetailerOffer).one()
    assert offer.is_active is False
    assert db.query(models.Product).count() == 1
    assert db.query(models.ProductPrice).count() == 1
    assert result["deactivated_offers"] == 1


def test_conflicting_offer_identity_rolls_back_entire_import(
    db: Session, retailer: models.Retailer
):
    original = models.Product(name="Original Product", brand="Original", category="Computers")
    matched = models.Product(name="Different Product", brand="Different", category="Computers")
    db.add_all([original, matched])
    db.flush()
    db.add(
        models.RetailerOffer(
            retailer_id=retailer.id,
            product_id=original.id,
            external_product_id="merchant-product-1",
        )
    )
    db.add(
        models.ProductIdentifier(
            product_id=matched.id,
            identifier_type="UPC",
            identifier_value="012345678905",
            normalized_value="012345678905",
            source="test",
        )
    )
    db.commit()

    with pytest.raises(ValueError, match="identity conflicts"):
        import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    assert db.query(models.Product).count() == 2
    offer = db.query(models.RetailerOffer).one()
    assert offer.product_id == original.id
    assert db.query(models.ProductPrice).count() == 0


def _add_mpn_product(
    db: Session, *, name: str, brand: str, mpn: str = "SHARED-MPN"
) -> models.Product:
    product = models.Product(name=name, brand=brand, category="Computers")
    db.add(product)
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type="MPN",
            identifier_value=mpn,
            normalized_value=normalize_identifier(mpn),
            source="test",
        )
    )
    db.commit()
    return product


def test_mpn_match_requires_brand_on_incoming_record(db: Session, retailer: models.Retailer):
    existing = _add_mpn_product(db, name="Brand A Laptop", brand="Brand A")

    result = import_rakuten_catalog(
        db,
        catalog(
            product_record(
                product_id="merchant-product-2",
                sku="SKU-2",
                name="Unbranded Laptop",
                brand=None,
                upc=None,
                manufacturer_part_number="SHARED-MPN",
            )
        ),
        retailer.id,
    )

    assert result["created_products"] == 1
    assert result["matched_products"] == 0
    assert db.query(models.Product).count() == 2
    assert db.query(models.RetailerOffer).one().product_id != existing.id


def test_mpn_match_rejects_different_brand(db: Session, retailer: models.Retailer):
    existing = _add_mpn_product(db, name="Brand A Laptop", brand="Brand A")

    result = import_rakuten_catalog(
        db,
        catalog(
            product_record(
                product_id="merchant-product-2",
                sku="SKU-2",
                name="Brand B Laptop",
                brand="Brand B",
                upc=None,
                manufacturer_part_number="SHARED-MPN",
            )
        ),
        retailer.id,
    )

    assert result["created_products"] == 1
    assert result["matched_products"] == 0
    assert db.query(models.Product).count() == 2
    assert db.query(models.RetailerOffer).one().product_id != existing.id


def test_mpn_match_accepts_same_brand_case_insensitively(db: Session, retailer: models.Retailer):
    existing = _add_mpn_product(db, name="Brand A Laptop", brand="Brand A")

    result = import_rakuten_catalog(
        db,
        catalog(
            product_record(
                product_id="merchant-product-2",
                sku="SKU-2",
                name="Brand A Laptop listing",
                brand="  BRAND A  ",
                upc=None,
                manufacturer_part_number="SHARED-MPN",
            )
        ),
        retailer.id,
    )

    assert result["created_products"] == 0
    assert result["matched_products"] == 1
    assert db.query(models.Product).count() == 1
    assert db.query(models.RetailerOffer).one().product_id == existing.id


def test_cross_type_upc_match_reuses_existing_gtin_identifier(
    db: Session, retailer: models.Retailer
):
    existing = models.Product(
        name="Product with GTIN",
        brand="Example Brand",
        category="Computers",
    )
    db.add(existing)
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=existing.id,
            identifier_type="GTIN",
            identifier_value="012345678905",
            normalized_value="012345678905",
            source="test",
        )
    )
    db.commit()

    result = import_rakuten_catalog(
        db,
        catalog(
            product_record(
                product_id="merchant-product-cross-type-upc",
                sku="SKU-CROSS-TYPE",
                upc="012345678905",
                manufacturer_part_number=None,
            )
        ),
        retailer.id,
    )

    offer = (
        db.query(models.RetailerOffer)
        .filter_by(external_product_id="merchant-product-cross-type-upc")
        .one()
    )
    identifiers = (
        db.query(models.ProductIdentifier).filter_by(normalized_value="012345678905").all()
    )
    assert result["created_products"] == 0
    assert result["matched_products"] == 1
    assert offer.product_id == existing.id
    assert len(identifiers) == 1
    assert identifiers[0].identifier_type == "GTIN"


def test_invalid_upc_is_never_used_for_matching_or_saved(db: Session, retailer: models.Retailer):
    existing = models.Product(name="Existing Product", brand="Example Brand", category="Computers")
    db.add(existing)
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=existing.id,
            identifier_type="UPC",
            identifier_value="012345678905",
            normalized_value="012345678905",
            source="test",
        )
    )
    db.commit()

    result = import_rakuten_catalog(
        db,
        catalog(
            product_record(
                product_id="merchant-product-invalid-upc",
                sku="SKU-INVALID",
                upc="012345678904",
                manufacturer_part_number=None,
            )
        ),
        retailer.id,
    )

    offer = (
        db.query(models.RetailerOffer)
        .filter_by(external_product_id="merchant-product-invalid-upc")
        .one()
    )
    assert result["created_products"] == 1
    assert result["matched_products"] == 0
    assert offer.product_id != existing.id
    assert (
        db.query(models.ProductIdentifier).filter_by(normalized_value="012345678904").count() == 0
    )


def test_sku_only_offer_is_enriched_with_external_product_id(
    db: Session, retailer: models.Retailer
):
    product = models.Product(name="Existing Laptop", brand="Example Brand", category="Computers")
    db.add(product)
    db.flush()
    offer = models.RetailerOffer(
        retailer_id=retailer.id,
        product_id=product.id,
        retailer_sku="SKU-1",
        external_product_id=None,
    )
    db.add(offer)
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type="UPC",
            identifier_value="012345678905",
            normalized_value="012345678905",
            source="test",
        )
    )
    db.commit()

    result = import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    db.refresh(offer)
    assert offer.external_product_id == "merchant-product-1"
    assert db.query(models.RetailerOffer).count() == 1
    assert result["updated_offers"] == 1


def test_conflicting_external_id_and_sku_rolls_back_import(db: Session, retailer: models.Retailer):
    first_product = models.Product(
        name="First Product", brand="Example Brand", category="Computers"
    )
    second_product = models.Product(
        name="Second Product", brand="Example Brand", category="Computers"
    )
    db.add_all([first_product, second_product])
    db.flush()
    db.add_all(
        [
            models.RetailerOffer(
                retailer_id=retailer.id,
                product_id=first_product.id,
                external_product_id="merchant-product-1",
                retailer_sku="OTHER-SKU",
            ),
            models.RetailerOffer(
                retailer_id=retailer.id,
                product_id=second_product.id,
                external_product_id="different-product",
                retailer_sku="SKU-1",
            ),
        ]
    )
    db.commit()

    with pytest.raises(ValueError, match="point to different offers"):
        import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    assert db.query(models.RetailerOffer).count() == 2
    assert db.query(models.ProductPrice).count() == 0


def test_ambiguous_duplicate_sku_is_rejected_without_import(db: Session, retailer: models.Retailer):
    first = models.Product(name="First", category="Computers")
    second = models.Product(name="Second", category="Computers")
    db.add_all([first, second])
    db.flush()
    db.add_all(
        [
            models.RetailerOffer(
                retailer_id=retailer.id,
                product_id=first.id,
                external_product_id="other-1",
                retailer_sku="SKU-DUPLICATE",
            ),
            models.RetailerOffer(
                retailer_id=retailer.id,
                product_id=second.id,
                external_product_id="other-2",
                retailer_sku="SKU-DUPLICATE",
            ),
        ]
    )
    db.commit()

    with pytest.raises(ValueError, match="SKU maps to multiple offers"):
        import_rakuten_catalog(
            db,
            catalog(
                product_record(
                    product_id=None,
                    sku="SKU-DUPLICATE",
                    upc=None,
                    manufacturer_part_number=None,
                )
            ),
            retailer.id,
        )

    assert db.query(models.ProductPrice).count() == 0


def test_import_creates_offer_without_price_when_feed_price_is_missing(
    db: Session, retailer: models.Retailer
):
    result = import_rakuten_catalog(
        db,
        catalog(product_record(price=None, retail_price=None)),
        retailer.id,
    )

    assert result["created_offers"] == 1
    assert result["price_records"] == 0
    assert db.query(models.RetailerOffer).count() == 1
    assert db.query(models.ProductPrice).count() == 0


def test_delta_delete_of_already_inactive_offer_is_a_noop(db: Session, retailer: models.Retailer):
    import_rakuten_catalog(db, catalog(product_record()), retailer.id)
    offer = db.query(models.RetailerOffer).one()
    offer.is_active = False
    db.commit()

    result = import_rakuten_catalog(
        db,
        catalog(product_record(price=None, retail_price=None, modification="D"), is_delta=True),
        retailer.id,
    )

    db.refresh(offer)
    assert offer.is_active is False
    assert result["deactivated_offers"] == 0
    assert db.query(models.ProductPrice).count() == 1


def test_import_rejects_missing_retailer(db: Session):
    with pytest.raises(ValueError, match="Retailer does not exist"):
        import_rakuten_catalog(db, catalog(product_record()), 999999)


def test_sku_match_rejects_offer_with_different_external_product_id(
    db: Session, retailer: models.Retailer
):
    product = models.Product(name="Existing SKU Product", category="Computers")
    db.add(product)
    db.flush()
    db.add(
        models.RetailerOffer(
            retailer_id=retailer.id,
            product_id=product.id,
            external_product_id="different-external-id",
            retailer_sku="SKU-1",
        )
    )
    db.commit()

    with pytest.raises(ValueError, match="different external product ID"):
        import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    assert db.query(models.ProductPrice).count() == 0


def test_save_identifier_ignores_empty_and_invalid_gtin_values(db: Session):
    from rakuten_import import _save_identifier

    product = models.Product(name="Identifier Guard Product", category="Electronics")
    db.add(product)
    db.commit()

    _save_identifier(db, product, "UPC", None, "test")
    _save_identifier(db, product, "UPC", "012345678904", "test")

    assert db.query(models.ProductIdentifier).count() == 0


def test_save_identifier_rejects_gtin_already_owned_by_another_product(db: Session):
    from rakuten_import import _save_identifier

    first = models.Product(name="GTIN Owner", category="Electronics")
    second = models.Product(name="GTIN Collision", category="Electronics")
    db.add_all([first, second])
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=first.id,
            identifier_type="GTIN",
            identifier_value="4006381333931",
            normalized_value="4006381333931",
            source="test",
        )
    )
    db.commit()

    with pytest.raises(ValueError, match="already assigned to a different catalogue product"):
        _save_identifier(db, second, "GTIN", "4006381333931", "Rakuten")

    db.rollback()
    assert db.query(models.ProductIdentifier).count() == 1


def test_ambiguous_upc_match_does_not_choose_between_legacy_products(
    db: Session, retailer: models.Retailer
):
    from sqlalchemy import text

    first = models.Product(name="Legacy Product One", category="Electronics")
    second = models.Product(name="Legacy Product Two", category="Electronics")
    db.add_all([first, second])
    db.flush()
    db.execute(text("DROP INDEX uq_product_identifiers_global"))
    db.execute(text("DROP INDEX uq_product_identifiers_gtin_family"))
    db.add_all(
        [
            models.ProductIdentifier(
                product_id=first.id,
                identifier_type="UPC",
                identifier_value="012345678905",
                normalized_value="012345678905",
                source="legacy-import",
            ),
            models.ProductIdentifier(
                product_id=second.id,
                identifier_type="EAN",
                identifier_value="012345678905",
                normalized_value="012345678905",
                source="legacy-import",
            ),
        ]
    )
    db.commit()

    with pytest.raises(ValueError, match="already assigned to a different catalogue product"):
        import_rakuten_catalog(
            db,
            catalog(
                product_record(
                    product_id="ambiguous-listing",
                    sku="AMBIGUOUS-SKU",
                    upc="012345678905",
                    manufacturer_part_number=None,
                )
            ),
            retailer.id,
        )
    db.rollback()
    assert db.query(models.Product).count() == 2


def test_find_offer_uses_external_id_when_incoming_sku_is_absent(
    db: Session, retailer: models.Retailer
):
    from rakuten_import import _find_offer

    product = models.Product(name="External ID Product", category="Computers")
    db.add(product)
    db.flush()
    offer = models.RetailerOffer(
        retailer_id=retailer.id,
        product_id=product.id,
        external_product_id="merchant-product-1",
        retailer_sku=None,
    )
    db.add(offer)
    db.commit()

    result = _find_offer(
        db,
        retailer.id,
        product_record(sku=None, upc=None, manufacturer_part_number=None),
    )

    assert result is not None
    assert result.id == offer.id


def test_find_offer_rejects_ambiguous_external_product_ids(
):
    from unittest.mock import MagicMock, sentinel

    from typing import cast

    from rakuten_import import _find_offer

    db = cast(Session, MagicMock())
    query = db.query.return_value
    query.filter.return_value.all.return_value = [sentinel.offer_one, sentinel.offer_two]

    with pytest.raises(ValueError, match="external product ID maps to multiple offers"):
        _find_offer(
            db,
            1,
            product_record(product_id="duplicate-external-id", sku=None),
        )
