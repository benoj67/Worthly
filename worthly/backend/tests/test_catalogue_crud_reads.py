"""Focused regression coverage for catalogue CRUD read paths."""

import os
import sys
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

import crud
import models
from database import Base


@pytest.fixture
def db() -> Iterator[Session]:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session: Session = sessionmaker(bind=engine)()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def test_product_categories_are_distinct_sorted_and_exclude_nulls(db: Session) -> None:
    db.add_all(
        [
            models.Product(name="Laptop", category="Computers"),
            models.Product(name="Desktop", category="Computers"),
            models.Product(name="Mouse", category="Accessories"),
            models.Product(name="Uncategorised item", category=None),
        ]
    )
    db.commit()

    assert crud.get_product_categories(db) == ["Accessories", "Computers"]


def test_retailers_are_returned_in_stable_name_order(db: Session) -> None:
    db.add_all(
        [
            models.Retailer(name="Walmart", website="https://walmart.ca"),
            models.Retailer(name="Amazon", website="https://amazon.ca"),
            models.Retailer(name="Best Buy", website="https://bestbuy.ca"),
        ]
    )
    db.commit()

    assert [retailer.name for retailer in crud.get_retailers(db)] == [
        "Amazon",
        "Best Buy",
        "Walmart",
    ]


def test_product_price_history_is_returned_oldest_first(db: Session) -> None:
    product = models.Product(name="Example Laptop", category="Computers")
    retailer = models.Retailer(name="Example Retailer", website="https://example.com")
    db.add_all([product, retailer])
    db.flush()

    now = datetime.now(UTC)
    db.add_all(
        [
            models.ProductPrice(
                product_id=product.id,
                retailer_id=retailer.id,
                price=Decimal("899.99"),
                currency="CAD",
                in_stock=True,
                recorded_at=now,
            ),
            models.ProductPrice(
                product_id=product.id,
                retailer_id=retailer.id,
                price=Decimal("999.99"),
                currency="CAD",
                in_stock=True,
                recorded_at=now - timedelta(days=7),
            ),
        ]
    )
    db.commit()

    history = crud.get_product_prices(db, product.id)

    assert [price.price for price in history] == [
        Decimal("999.99"),
        Decimal("899.99"),
    ]
    assert crud.get_product_prices(db, 999999) == []
