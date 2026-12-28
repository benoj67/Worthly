import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import crud
import models
from database import Base


def test_catalogue_health_reports_coverage_and_price_freshness():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()

    try:
        retailer = models.Retailer(name="Example Retailer", website="https://example.com")
        complete = models.Product(
            name="Example Laptop",
            brand="Example",
            category="Computers",
            image_url="https://example.com/laptop.jpg",
        )
        incomplete = models.Product(
            name="Unidentified Monitor",
            brand="Example",
            category="Displays",
        )
        session.add_all([retailer, complete, incomplete])
        session.flush()

        session.add(
            models.ProductIdentifier(
                product_id=complete.id,
                identifier_type="UPC",
                identifier_value="012345678905",
                normalized_value="012345678905",
                source="test",
            )
        )
        offer = models.RetailerOffer(
            product_id=complete.id,
            retailer_id=retailer.id,
            external_product_id="retailer-item-1",
            is_active=True,
        )
        session.add(offer)
        session.flush()
        session.add(
            models.ProductPrice(
                product_id=complete.id,
                retailer_id=retailer.id,
                offer_id=offer.id,
                price=899.99,
                currency="CAD",
                in_stock=True,
                recorded_at=datetime.now(timezone.utc) - timedelta(days=10),
            )
        )
        session.commit()

        health = crud.get_catalogue_health(session)

        assert health["products"] == 2
        assert health["retailers"] == 1
        assert health["active_offers"] == 1
        assert health["inactive_offers"] == 0
        assert health["price_records"] == 1
        assert health["products_missing_images"] == 1
        assert health["products_missing_identifiers"] == 1
        assert health["products_with_stale_prices_7d"] == 1
        assert health["latest_price_at"] is not None
    finally:
        session.close()
        engine.dispose()


def test_catalogue_health_handles_an_empty_database():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()

    try:
        health = crud.get_catalogue_health(session)
        assert health["products"] == 0
        assert health["retailers"] == 0
        assert health["active_offers"] == 0
        assert health["price_records"] == 0
        assert health["latest_price_at"] is None
    finally:
        session.close()
        engine.dispose()
