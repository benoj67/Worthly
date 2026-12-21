import os
import sys
from pathlib import Path
from datetime import datetime, timedelta, timezone
from decimal import Decimal

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import crud
import models
from database import Base


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def add_price(db, product, retailer, amount, recorded_at, *, offer=None, in_stock=True):
    value = models.ProductPrice(
        product_id=product.id,
        retailer_id=retailer.id,
        offer_id=offer.id if offer else None,
        price=Decimal(amount),
        currency="CAD",
        product_url="https://merchant.example/product",
        in_stock=in_stock,
        recorded_at=recorded_at,
    )
    db.add(value)
    db.flush()
    return value


def test_comparison_returns_latest_price_per_active_offer(db):
    product = models.Product(name="Laptop", category="Computers")
    retailer = models.Retailer(name="Example Store")
    db.add_all([product, retailer])
    db.flush()

    offer_a = models.RetailerOffer(
        product_id=product.id,
        retailer_id=retailer.id,
        external_product_id="offer-a",
        buy_url="https://affiliate.example/a",
        is_active=True,
    )
    offer_b = models.RetailerOffer(
        product_id=product.id,
        retailer_id=retailer.id,
        external_product_id="offer-b",
        is_active=True,
    )
    inactive_offer = models.RetailerOffer(
        product_id=product.id,
        retailer_id=retailer.id,
        external_product_id="offer-old",
        is_active=False,
    )
    db.add_all([offer_a, offer_b, inactive_offer])
    db.flush()

    now = datetime.now(timezone.utc)
    add_price(db, product, retailer, "799.99", now - timedelta(days=2), offer=offer_a)
    add_price(db, product, retailer, "899.99", now, offer=offer_a)
    add_price(db, product, retailer, "849.99", now, offer=offer_b)
    add_price(db, product, retailer, "699.99", now, offer=inactive_offer)
    db.commit()

    results = crud.compare_product_prices(db, product.id)

    assert len(results) == 2
    assert [row[0].price for row in results] == [
        Decimal("849.99"),
        Decimal("899.99"),
    ]
    assert results[1][2] == "https://affiliate.example/a"


def test_manual_prices_collapse_to_latest_per_retailer(db):
    product = models.Product(name="Monitor", category="Electronics")
    retailer = models.Retailer(name="Manual Store")
    db.add_all([product, retailer])
    db.flush()

    now = datetime.now(timezone.utc)
    add_price(db, product, retailer, "499.99", now - timedelta(days=1))
    add_price(db, product, retailer, "449.99", now)
    db.commit()

    results = crud.compare_product_prices(db, product.id)

    assert len(results) == 1
    assert results[0][0].price == Decimal("449.99")
    assert results[0][2] is None


def test_comparison_uses_id_to_break_equal_timestamp_ties(db):
    product = models.Product(name="Keyboard", category="Electronics")
    retailer = models.Retailer(name="Tie Store")
    db.add_all([product, retailer])
    db.flush()

    timestamp = datetime.now(timezone.utc)
    add_price(db, product, retailer, "129.99", timestamp)
    add_price(db, product, retailer, "119.99", timestamp)
    db.commit()

    results = crud.compare_product_prices(db, product.id)

    assert len(results) == 1
    assert results[0][0].price == Decimal("119.99")
