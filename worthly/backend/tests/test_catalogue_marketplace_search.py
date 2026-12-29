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


def add_offer(
    db: Session,
    *,
    name: str,
    retailer_name: str,
    price: str,
    recorded_at: datetime,
    brand: str | None = "ACME",
    model_number: str | None = None,
    offer_active: bool = True,
    in_stock: bool = True,
    image_url: str | None = None,
    buy_url: str | None = None,
    offer_product_url: str | None = None,
    currency: str = "CAD",
) -> tuple[models.Product, models.ProductPrice]:
    product = models.Product(
        name=name,
        brand=brand,
        category="Computers",
        model_number=model_number,
        image_url="https://images.example/product.jpg",
    )
    retailer = models.Retailer(name=retailer_name)
    db.add_all([product, retailer])
    db.flush()

    offer = models.RetailerOffer(
        product_id=product.id,
        retailer_id=retailer.id,
        external_product_id=f"{retailer_name}-{name}",
        image_url=image_url,
        buy_url=buy_url,
        product_url=offer_product_url,
        shipping_information="Free shipping",
        availability="IN_STOCK",
        source_updated_at=recorded_at,
        is_active=offer_active,
    )
    db.add(offer)
    db.flush()

    price_record = models.ProductPrice(
        product_id=product.id,
        retailer_id=retailer.id,
        offer_id=offer.id,
        price=Decimal(price),
        currency=currency,
        in_stock=in_stock,
        recorded_at=recorded_at,
    )
    db.add(price_record)
    db.flush()
    return product, price_record


def test_catalogue_search_rejects_queries_shorter_than_two_characters(db: Session):
    assert crud.search_catalogue_offers(db, "") == []
    assert crud.search_catalogue_offers(db, "x") == []
    assert crud.search_catalogue_offers(db, "  ") == []


def test_catalogue_search_returns_latest_active_in_stock_offer_with_fallback_fields(
    db: Session,
):
    now = datetime(2026, 12, 1, tzinfo=UTC)
    product, older_price = add_offer(
        db,
        name="Example Laptop",
        retailer_name="Example Retailer",
        price="899.99",
        recorded_at=now - timedelta(days=1),
        model_number="EX-100",
        image_url=None,
        buy_url="https://buy.example/laptop",
        offer_product_url="https://product.example/laptop",
    )
    latest_price = models.ProductPrice(
        product_id=product.id,
        retailer_id=older_price.retailer_id,
        offer_id=older_price.offer_id,
        price=Decimal("799.99"),
        currency="CAD",
        in_stock=True,
        recorded_at=now,
    )
    db.add(latest_price)
    db.commit()

    results = crud.search_catalogue_offers(db, "  example   laptop ")

    assert len(results) == 1
    assert results[0] == {
        "id": latest_price.id,
        "product_id": product.id,
        "title": "Example Laptop",
        "brand": "ACME",
        "retailer": "Example Retailer",
        "price": 799.99,
        "currency": "CAD",
        "image_url": "https://images.example/product.jpg",
        "item_url": "https://buy.example/laptop",
        "shipping_information": "Free shipping",
        "availability": "IN_STOCK",
        "recorded_at": now.replace(tzinfo=None).isoformat(),
        "source_updated_at": (now - timedelta(days=1)).replace(tzinfo=None).isoformat(),
        "source": "Worthly retailer catalogue",
    }


def test_catalogue_search_excludes_inactive_offers_and_out_of_stock_prices(db: Session):
    now = datetime(2026, 12, 1, tzinfo=UTC)
    add_offer(
        db,
        name="Active Laptop",
        retailer_name="Active Retailer",
        price="500.00",
        recorded_at=now,
    )
    add_offer(
        db,
        name="Inactive Laptop",
        retailer_name="Inactive Retailer",
        price="400.00",
        recorded_at=now,
        offer_active=False,
    )
    add_offer(
        db,
        name="Out of Stock Laptop",
        retailer_name="Out of Stock Retailer",
        price="300.00",
        recorded_at=now,
        in_stock=False,
    )
    db.commit()

    results = crud.search_catalogue_offers(db, "laptop")

    assert [item["title"] for item in results] == ["Active Laptop"]


def test_catalogue_search_sorts_by_price_and_newest_and_applies_pagination(db: Session):
    now = datetime(2026, 12, 1, tzinfo=UTC)
    add_offer(
        db,
        name="Alpha Laptop",
        retailer_name="Retailer A",
        price="700.00",
        recorded_at=now - timedelta(days=2),
    )
    add_offer(
        db,
        name="Beta Laptop",
        retailer_name="Retailer B",
        price="500.00",
        recorded_at=now,
    )
    add_offer(
        db,
        name="Gamma Laptop",
        retailer_name="Retailer C",
        price="600.00",
        recorded_at=now - timedelta(days=1),
    )
    db.commit()

    by_default = crud.search_catalogue_offers(db, "laptop")
    by_price = crud.search_catalogue_offers(db, "laptop", sort_by="price")
    by_newest = crud.search_catalogue_offers(db, "laptop", sort_by="newest")
    second_by_price = crud.search_catalogue_offers(
        db,
        "laptop",
        sort_by="price",
        limit=1,
        offset=1,
    )

    assert [item["title"] for item in by_default] == [
        "Alpha Laptop",
        "Beta Laptop",
        "Gamma Laptop",
    ]
    assert [item["title"] for item in by_price] == [
        "Beta Laptop",
        "Gamma Laptop",
        "Alpha Laptop",
    ]
    assert [item["title"] for item in by_newest] == [
        "Beta Laptop",
        "Gamma Laptop",
        "Alpha Laptop",
    ]
    assert [item["title"] for item in second_by_price] == ["Gamma Laptop"]


def test_catalogue_search_keeps_only_latest_legacy_price_per_product_and_retailer(
    db: Session,
):
    now = datetime(2026, 12, 1, tzinfo=UTC)
    product = models.Product(
        name="Legacy Laptop",
        brand="ACME",
        category="Computers",
    )
    retailer = models.Retailer(name="Legacy Retailer")
    db.add_all([product, retailer])
    db.flush()

    older = models.ProductPrice(
        product_id=product.id,
        retailer_id=retailer.id,
        price=Decimal("900.00"),
        currency="CAD",
        in_stock=True,
        recorded_at=now - timedelta(days=1),
    )
    latest = models.ProductPrice(
        product_id=product.id,
        retailer_id=retailer.id,
        price=Decimal("850.00"),
        currency="CAD",
        in_stock=True,
        recorded_at=now,
    )
    db.add_all([older, latest])
    db.commit()

    results = crud.search_catalogue_offers(db, "legacy")

    assert len(results) == 1
    assert results[0]["id"] == latest.id
    assert results[0]["price"] == 850.0
    assert results[0]["item_url"] is None
