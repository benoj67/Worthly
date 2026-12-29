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


def add_price(
    db: Session,
    product: models.Product,
    retailer: models.Retailer,
    amount: str,
    recorded_at: datetime,
    *,
    offer: models.RetailerOffer | None = None,
    in_stock: bool = True,
    currency: str = "CAD",
) -> models.ProductPrice:
    value = models.ProductPrice(
        product_id=product.id,
        retailer_id=retailer.id,
        offer_id=offer.id if offer else None,
        price=Decimal(amount),
        currency=currency,
        product_url="https://merchant.example/product",
        in_stock=in_stock,
        recorded_at=recorded_at,
    )
    db.add(value)
    db.flush()
    return value


def test_comparison_returns_latest_price_per_active_offer(db: Session):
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

    now = datetime.now(UTC)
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


def test_manual_prices_collapse_to_latest_per_retailer(db: Session):
    product = models.Product(name="Monitor", category="Electronics")
    retailer = models.Retailer(name="Manual Store")
    db.add_all([product, retailer])
    db.flush()

    now = datetime.now(UTC)
    add_price(db, product, retailer, "499.99", now - timedelta(days=1))
    add_price(db, product, retailer, "449.99", now)
    db.commit()

    results = crud.compare_product_prices(db, product.id)

    assert len(results) == 1
    assert results[0][0].price == Decimal("449.99")
    assert results[0][2] is None


def test_comparison_uses_id_to_break_equal_timestamp_ties(db: Session):
    product = models.Product(name="Keyboard", category="Electronics")
    retailer = models.Retailer(name="Tie Store")
    db.add_all([product, retailer])
    db.flush()

    timestamp = datetime.now(UTC)
    add_price(db, product, retailer, "129.99", timestamp)
    add_price(db, product, retailer, "119.99", timestamp)
    db.commit()

    results = crud.compare_product_prices(db, product.id)

    assert len(results) == 1
    assert results[0][0].price == Decimal("119.99")


def test_comparison_groups_currencies_before_comparing_amounts(db: Session):
    product = models.Product(name="Camera", category="Electronics")
    cad_store = models.Retailer(name="Canadian Store")
    usd_store = models.Retailer(name="US Store")
    db.add_all([product, cad_store, usd_store])
    db.flush()
    now = datetime.now(UTC)
    add_price(db, product, cad_store, "899.99", now, currency="CAD")
    add_price(db, product, usd_store, "599.99", now, currency="USD")
    db.commit()
    results = crud.compare_product_prices(db, product.id)
    assert [(row[0].currency, row[0].price) for row in results] == [
        ("CAD", Decimal("899.99")),
        ("USD", Decimal("599.99")),
    ]


def test_price_analytics_uses_only_cad_records(db: Session):
    product = models.Product(name="GPU", category="Electronics")
    retailer = models.Retailer(name="Currency Store")
    db.add_all([product, retailer])
    db.flush()
    now = datetime.now(UTC)
    add_price(db, product, retailer, "800.00", now - timedelta(days=2), currency="CAD")
    add_price(db, product, retailer, "900.00", now, currency="CAD")
    add_price(db, product, retailer, "500.00", now + timedelta(seconds=1), currency="USD")
    db.commit()
    analytics = crud.get_product_price_analytics(db, product.id)
    assert analytics["price_count"] == 2
    assert analytics["current_price"] == Decimal("900.00")
    assert analytics["average_price"] == Decimal("850.00")
    assert analytics["lowest_price"] == Decimal("800.00")
    assert analytics["highest_price"] == Decimal("900.00")


def test_comparison_returns_offers_from_multiple_retailers_with_shipping(db: Session):
    product = models.Product(name="USB-C Dock", category="Computers")
    retailer_a = models.Retailer(name="Retailer A")
    retailer_b = models.Retailer(name="Retailer B")
    db.add_all([product, retailer_a, retailer_b])
    db.flush()

    offer_a = models.RetailerOffer(
        product_id=product.id,
        retailer_id=retailer_a.id,
        external_product_id="a-123",
        shipping_information="Shipping: $8.99",
        availability="in-stock",
        is_active=True,
    )
    offer_b = models.RetailerOffer(
        product_id=product.id,
        retailer_id=retailer_b.id,
        external_product_id="b-456",
        shipping_information="Free shipping",
        availability="in-stock",
        is_active=True,
    )
    db.add_all([offer_a, offer_b])
    db.flush()

    now = datetime.now(UTC)
    add_price(db, product, retailer_a, "129.99", now, offer=offer_a)
    add_price(db, product, retailer_b, "139.99", now, offer=offer_b)
    db.commit()

    results = crud.compare_product_prices(db, product.id)

    assert [row[1] for row in results] == ["Retailer A", "Retailer B"]
    assert [row[3] for row in results] == ["Shipping: $8.99", "Free shipping"]
    assert [row[4] for row in results] == ["in-stock", "in-stock"]


@pytest.mark.parametrize(
    ("current", "average", "lowest", "expected_score"),
    [
        (Decimal("101"), Decimal("105"), Decimal("100"), 84),
        (Decimal("105"), Decimal("110"), Decimal("100"), 83),
        (Decimal("110"), Decimal("120"), Decimal("100"), 97),
        (Decimal("120"), Decimal("130"), Decimal("100"), 88),
        (Decimal("200"), Decimal("100"), Decimal("50"), 0),
        (Decimal("50"), Decimal("100"), Decimal("49"), 100),
    ],
)
def test_deal_score_applies_discount_and_lowest_price_thresholds(
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
    current: Decimal,
    average: Decimal,
    lowest: Decimal,
    expected_score: int,
):
    def fake_analytics(_db: Session, _product_id: int) -> dict[str, Decimal | None]:
        return {
            "current_price": current,
            "average_price": average,
            "lowest_price": lowest,
        }

    monkeypatch.setattr(crud, "get_product_price_analytics", fake_analytics)

    result = crud.get_product_deal_score(db, 42)

    assert result is not None
    assert result["product_id"] == 42
    assert result["deal_score"] == expected_score


@pytest.mark.parametrize(
    ("current", "average", "lowest"),
    [
        (None, Decimal("100"), Decimal("90")),
        (Decimal("95"), None, Decimal("90")),
        (Decimal("95"), Decimal("100"), None),
        (Decimal("95"), Decimal("0"), Decimal("90")),
        (Decimal("95"), Decimal("-1"), Decimal("90")),
    ],
)
def test_deal_score_is_unavailable_without_valid_price_inputs(
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
    current: Decimal | None,
    average: Decimal | None,
    lowest: Decimal | None,
):
    def fake_analytics(_db: Session, _product_id: int) -> dict[str, Decimal | None]:
        return {
            "current_price": current,
            "average_price": average,
            "lowest_price": lowest,
        }

    monkeypatch.setattr(crud, "get_product_price_analytics", fake_analytics)

    assert crud.get_product_deal_score(db, 42) is None


def test_price_analytics_keeps_out_of_stock_history_but_hides_current_price(db: Session):
    product = models.Product(name="Graphics Card", category="Computers")
    retailer = models.Retailer(name="Example Store")
    db.add_all([product, retailer])
    db.flush()

    now = datetime.now(UTC)
    add_price(db, product, retailer, "100.00", now - timedelta(days=5), in_stock=True)
    add_price(db, product, retailer, "80.00", now, in_stock=False)
    db.commit()

    analytics = crud.get_product_price_analytics(db, product.id)

    assert analytics["price_count"] == 2
    assert analytics["current_price"] is None
    assert analytics["average_price"] == Decimal("90.00")
    assert analytics["lowest_price"] == Decimal("80.00")
    assert analytics["highest_price"] == Decimal("100.00")


def test_price_analytics_returns_empty_cad_metrics_for_usd_only_history(db: Session):
    product = models.Product(name="Imported Camera", category="Electronics")
    retailer = models.Retailer(name="US Store")
    db.add_all([product, retailer])
    db.flush()

    add_price(db, product, retailer, "499.99", datetime.now(UTC), currency="USD")
    db.commit()

    analytics = crud.get_product_price_analytics(db, product.id)

    assert analytics == {
        "price_count": 0,
        "current_price": None,
        "average_price": None,
        "lowest_price": None,
        "highest_price": None,
    }
