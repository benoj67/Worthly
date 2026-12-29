"""Regression tests for transactional Rakuten catalogue imports."""

import os
import sys
from collections.abc import Iterator
from dataclasses import replace
from decimal import Decimal
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

import models
from database import Base
from rakuten_feed import ParsedCatalog, RakutenProduct
from rakuten_import import import_rakuten_catalog


@pytest.fixture
def import_session() -> Iterator[tuple[Session, int]]:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        retailer = models.Retailer(name="Rakuten Test Retailer", website="https://example.com")
        db.add(retailer)
        db.commit()
        yield db, retailer.id
    engine.dispose()


def _product(*, modification: str = "U") -> RakutenProduct:
    return RakutenProduct(
        product_id="external-product-1",
        name="Example Laptop",
        sku="SKU-123",
        category="Computers",
        product_url="https://example.com/product",
        image_url="https://example.com/image.jpg",
        buy_url="https://tracking.example/buy",
        description="Example description",
        price=Decimal("899.99"),
        retail_price=Decimal("999.99"),
        brand="Example Brand",
        manufacturer_part_number="MODEL-123",
        availability="in-stock",
        upc="012345678905",
        currency="CAD",
        attributes=(),
        modification=modification,
    )


def _catalog(item: RakutenProduct, *, is_delta: bool = False) -> ParsedCatalog:
    return ParsedCatalog(
        merchant_id="merchant-123",
        merchant_name="Rakuten Test Retailer",
        generated_at="2026-12-29T00:00:00Z",
        products=(item,),
        declared_product_count=1,
        is_delta=is_delta,
    )


def test_import_creates_product_offer_price_and_valid_identifiers(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session

    result = import_rakuten_catalog(db, _catalog(_product()), retailer_id)

    product = db.query(models.Product).one()
    offer = db.query(models.RetailerOffer).one()
    price = db.query(models.ProductPrice).one()
    identifiers = db.query(models.ProductIdentifier).all()

    assert result["created_products"] == 1
    assert result["matched_products"] == 0
    assert result["created_offers"] == 1
    assert result["price_records"] == 1
    assert product.name == "Example Laptop"
    assert product.brand == "Example Brand"
    assert offer.external_product_id == "external-product-1"
    assert offer.retailer_sku == "SKU-123"
    assert offer.buy_url == "https://tracking.example/buy"
    assert offer.is_active is True
    assert price.price == Decimal("899.99")
    assert price.retail_price == Decimal("999.99")
    assert price.currency == "CAD"
    assert price.offer_id == offer.id
    assert {
        (identifier.identifier_type, identifier.normalized_value) for identifier in identifiers
    } == {
        ("UPC", "012345678905"),
        ("MPN", "MODEL123"),
    }


def test_reimport_updates_existing_offer_without_duplicate_unchanged_price(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session
    catalog = _catalog(_product())

    first = import_rakuten_catalog(db, catalog, retailer_id)
    second = import_rakuten_catalog(db, catalog, retailer_id)

    assert first["created_products"] == 1
    assert first["created_offers"] == 1
    assert second["created_products"] == 0
    assert second["matched_products"] == 1
    assert second["updated_offers"] == 1
    assert second["price_records"] == 0
    assert db.query(models.Product).count() == 1
    assert db.query(models.RetailerOffer).count() == 1
    assert db.query(models.ProductPrice).count() == 1


def test_delta_deletion_deactivates_offer_without_creating_a_price(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session
    import_rakuten_catalog(db, _catalog(_product()), retailer_id)
    deletion = replace(
        _product(modification="D"),
        product_id=None,
        name="",
        price=None,
        retail_price=None,
        upc="",
        manufacturer_part_number=None,
    )

    result = import_rakuten_catalog(db, _catalog(deletion, is_delta=True), retailer_id)

    offer = db.query(models.RetailerOffer).one()
    assert result["deactivated_offers"] == 1
    assert offer.is_active is False
    assert db.query(models.Product).count() == 1
    assert db.query(models.ProductPrice).count() == 1


def test_import_rejects_missing_retailer_without_writing_data(
    import_session: tuple[Session, int],
) -> None:
    db, _ = import_session

    with pytest.raises(ValueError, match="Retailer does not exist"):
        import_rakuten_catalog(db, _catalog(_product()), 999999)

    assert db.query(models.Product).count() == 0
    assert db.query(models.RetailerOffer).count() == 0
    assert db.query(models.ProductPrice).count() == 0


def test_import_matches_existing_product_by_valid_upc_and_enriches_image(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session
    product = models.Product(name="Existing Laptop", brand="Example Brand", category="Computers")
    db.add(product)
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type="UPC",
            identifier_value="012345678905",
            normalized_value="012345678905",
            source="existing-catalogue",
        )
    )
    db.commit()

    result = import_rakuten_catalog(db, _catalog(_product()), retailer_id)

    assert result["matched_products"] == 1
    assert result["created_products"] == 0
    assert db.query(models.Product).count() == 1
    assert product.image_url == "https://example.com/image.jpg"
    assert db.query(models.RetailerOffer).one().product_id == product.id


def test_import_matches_mpn_only_when_manufacturer_brand_matches(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session
    product = models.Product(name="Existing Laptop", brand="Example Brand", category="Computers")
    db.add(product)
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type="MPN",
            identifier_value="MODEL-123",
            normalized_value="MODEL123",
            source="existing-catalogue",
        )
    )
    db.commit()
    item = replace(_product(), upc="", brand=" example brand ")

    result = import_rakuten_catalog(db, _catalog(item), retailer_id)

    assert result["matched_products"] == 1
    assert result["created_products"] == 0
    assert db.query(models.Product).count() == 1
    assert db.query(models.RetailerOffer).one().product_id == product.id


def test_import_does_not_match_mpn_across_different_brands(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session
    product = models.Product(
        name="Other Manufacturer Laptop", brand="Other Brand", category="Computers"
    )
    db.add(product)
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type="MPN",
            identifier_value="MODEL-123",
            normalized_value="MODEL123",
            source="existing-catalogue",
        )
    )
    db.commit()
    item = replace(_product(), upc="")

    result = import_rakuten_catalog(db, _catalog(item), retailer_id)

    assert result["matched_products"] == 0
    assert result["created_products"] == 1
    assert db.query(models.Product).count() == 2
    assert db.query(models.RetailerOffer).one().product_id != product.id



def test_import_does_not_choose_between_ambiguous_same_brand_mpn_matches(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session
    products = [
        models.Product(name=f"Existing Laptop {index}", brand="Example Brand", category="Computers")
        for index in (1, 2)
    ]
    db.add_all(products)
    db.flush()
    db.add_all(
        [
            models.ProductIdentifier(
                product_id=product.id,
                identifier_type="MPN",
                identifier_value="MODEL-123",
                normalized_value="MODEL123",
                source="existing-catalogue",
            )
            for product in products
        ]
    )
    db.commit()
    item = replace(_product(), upc="")

    result = import_rakuten_catalog(db, _catalog(item), retailer_id)

    assert result["matched_products"] == 0
    assert result["created_products"] == 1
    assert db.query(models.Product).count() == 3
    imported_offer = db.query(models.RetailerOffer).one()
    assert imported_offer.product_id not in {product.id for product in products}


def test_import_rejects_cross_type_gtin_collision_without_attaching_offer(
    import_session: tuple[Session, int],
) -> None:
    db, retailer_id = import_session
    # Simulate a legacy database state from before the cross-type GTIN-family
    # uniqueness index was introduced. The importer must still fail closed.
    db.execute(text("DROP INDEX uq_product_identifiers_gtin_family"))
    products = [
        models.Product(
            name=f"Existing Product {index}", brand="Example Brand", category="Computers"
        )
        for index in (1, 2)
    ]
    db.add_all(products)
    db.flush()
    db.add_all(
        [
            models.ProductIdentifier(
                product_id=products[0].id,
                identifier_type="UPC",
                identifier_value="012345678905",
                normalized_value="012345678905",
                source="existing-catalogue",
            ),
            models.ProductIdentifier(
                product_id=products[1].id,
                identifier_type="EAN",
                identifier_value="012345678905",
                normalized_value="012345678905",
                source="existing-catalogue",
            ),
        ]
    )
    db.commit()

    with pytest.raises(ValueError, match="already assigned to a different catalogue product"):
        import_rakuten_catalog(db, _catalog(_product()), retailer_id)

    assert db.query(models.Product).count() == 2
    assert db.query(models.RetailerOffer).count() == 0
    assert db.query(models.ProductPrice).count() == 0
