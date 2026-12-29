import os
import sys
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

import crud
import models
import schemas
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


def test_affiliate_click_summary_aggregates_windows_and_dimensions(db: Session):
    product = models.Product(name="Example Laptop", category="Computers")
    db.add(product)
    db.flush()

    now = datetime.now(UTC)
    db.add_all(
        [
            models.AffiliateClick(
                product_id=product.id,
                retailer="Amazon",
                placement="product_comparison",
                campaign="summer",
                created_at=now - timedelta(days=1),
            ),
            models.AffiliateClick(
                product_id=product.id,
                retailer="Amazon",
                placement="product_comparison",
                created_at=now - timedelta(days=6),
            ),
            models.AffiliateClick(
                product_id=None,
                retailer="eBay",
                placement="ebay_search",
                created_at=now - timedelta(days=8),
            ),
            models.AffiliateClick(
                product_id=product.id,
                retailer="Old Retailer",
                placement="amazon_search",
                created_at=now - timedelta(days=31),
            ),
        ]
    )
    db.commit()

    summary = crud.get_affiliate_click_summary(db)

    assert summary["last_7_days"] == 2
    assert summary["last_30_days"] == 3
    assert summary["by_retailer_30_days"] == [
        {"retailer": "Amazon", "clicks": 2},
        {"retailer": "eBay", "clicks": 1},
    ]
    assert summary["by_placement_30_days"] == [
        {"placement": "product_comparison", "clicks": 2},
        {"placement": "ebay_search", "clicks": 1},
    ]
    assert summary["top_products_30_days"] == [
        {"product_id": product.id, "product_name": "Example Laptop", "clicks": 2}
    ]


def test_record_affiliate_click_persists_valid_event_without_product(db: Session):
    click = schemas.AffiliateClickCreate(
        retailer=" Amazon ",
        placement="amazon_search",
        campaign=" summer ",
    )

    result = crud.record_affiliate_click(db, click)

    assert result is not None
    assert result.retailer == "Amazon"
    assert result.placement == "amazon_search"
    assert result.campaign == "summer"
    assert result.product_id is None
    assert db.query(models.AffiliateClick).count() == 1


def test_record_affiliate_click_rejects_unknown_product(db: Session):
    click = schemas.AffiliateClickCreate(
        product_id=999,
        retailer="Amazon",
        placement="product_comparison",
    )

    assert crud.record_affiliate_click(db, click) is None
    assert db.query(models.AffiliateClick).count() == 0


def test_affiliate_click_summary_returns_zeroed_empty_aggregates(db: Session):
    summary = crud.get_affiliate_click_summary(db)

    assert summary == {
        "last_7_days": 0,
        "last_30_days": 0,
        "by_retailer_30_days": [],
        "by_placement_30_days": [],
        "top_products_30_days": [],
    }
