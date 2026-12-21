import os
from decimal import Decimal

# The production database module requires a URL at import time. Tests create
# their own isolated SQLite engine, so provide a harmless default for imports.
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import models
from database import Base
from rakuten_feed import ParsedCatalog, RakutenProduct
from rakuten_import import import_rakuten_catalog


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine)
    session = session_factory()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture
def retailer(db):
    value = models.Retailer(name="Example Merchant", website="https://example.com")
    db.add(value)
    db.commit()
    return value


def product_record(**overrides):
    values = {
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


def catalog(*items, is_delta=False):
    return ParsedCatalog(
        merchant_id="12345",
        merchant_name="Example Merchant",
        generated_at="2026-12-21T00:00:00Z",
        products=tuple(items),
        declared_product_count=len(items),
        is_delta=is_delta,
    )


def test_import_creates_product_offer_identifier_and_price(db, retailer):
    result = import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    product = db.query(models.Product).one()
    offer = db.query(models.RetailerOffer).one()
    price = db.query(models.ProductPrice).one()
    identifier = db.query(models.ProductIdentifier).filter_by(
        identifier_type="UPC"
    ).one()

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


def test_reimport_does_not_duplicate_offer_or_unchanged_price(db, retailer):
    item = product_record()
    import_rakuten_catalog(db, catalog(item), retailer.id)

    result = import_rakuten_catalog(db, catalog(item), retailer.id)

    assert db.query(models.Product).count() == 1
    assert db.query(models.RetailerOffer).count() == 1
    assert db.query(models.ProductPrice).count() == 1
    assert result["matched_products"] == 1
    assert result["updated_offers"] == 1
    assert result["price_records"] == 0


def test_changed_price_adds_history_without_new_offer(db, retailer):
    import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    changed = product_record(price=Decimal("849.99"))
    result = import_rakuten_catalog(db, catalog(changed), retailer.id)

    prices = db.query(models.ProductPrice).order_by(models.ProductPrice.id).all()
    assert len(prices) == 2
    assert prices[-1].price == Decimal("849.99")
    assert db.query(models.RetailerOffer).count() == 1
    assert result["price_records"] == 1


def test_delta_delete_deactivates_offer_without_deleting_history(db, retailer):
    import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    deletion = product_record(price=None, retail_price=None, modification="D")
    result = import_rakuten_catalog(
        db, catalog(deletion, is_delta=True), retailer.id
    )

    offer = db.query(models.RetailerOffer).one()
    assert offer.is_active is False
    assert db.query(models.Product).count() == 1
    assert db.query(models.ProductPrice).count() == 1
    assert result["deactivated_offers"] == 1


def test_conflicting_offer_identity_rolls_back_entire_import(db, retailer):
    original = models.Product(
        name="Original Product", brand="Original", category="Computers"
    )
    matched = models.Product(
        name="Different Product", brand="Different", category="Computers"
    )
    db.add_all([original, matched])
    db.flush()
    db.add(models.RetailerOffer(
        retailer_id=retailer.id,
        product_id=original.id,
        external_product_id="merchant-product-1",
    ))
    db.add(models.ProductIdentifier(
        product_id=matched.id,
        identifier_type="UPC",
        identifier_value="012345678905",
        normalized_value="012345678905",
        source="test",
    ))
    db.commit()

    with pytest.raises(ValueError, match="identity conflicts"):
        import_rakuten_catalog(db, catalog(product_record()), retailer.id)

    assert db.query(models.Product).count() == 2
    offer = db.query(models.RetailerOffer).one()
    assert offer.product_id == original.id
    assert db.query(models.ProductPrice).count() == 0
