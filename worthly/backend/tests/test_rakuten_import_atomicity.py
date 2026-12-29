"""Regression tests for atomic rollback of multi-record Rakuten imports."""

import os
import sys
from collections.abc import Iterator
from decimal import Decimal
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

import models
from database import Base
from rakuten_feed import ParsedCatalog, RakutenProduct
from rakuten_import import import_rakuten_catalog


def _product(
    *,
    product_id: str,
    sku: str,
    upc: str,
    name: str,
    manufacturer_part_number: str | None = None,
) -> RakutenProduct:
    return RakutenProduct(
        product_id=product_id,
        name=name,
        sku=sku,
        category="Computers",
        product_url=f"https://example.com/{product_id}",
        image_url=None,
        buy_url=f"https://example.com/buy/{product_id}",
        description=None,
        price=Decimal("899.99"),
        retail_price=Decimal("999.99"),
        brand="Example Brand",
        manufacturer_part_number=manufacturer_part_number,
        availability="in-stock",
        upc=upc,
        currency="CAD",
        attributes=(),
    )


def _catalog(*products: RakutenProduct) -> ParsedCatalog:
    return ParsedCatalog(
        merchant_id="merchant-atomicity",
        merchant_name="Atomicity Test Merchant",
        generated_at="2026-12-29T00:00:00Z",
        products=products,
        declared_product_count=len(products),
        is_delta=False,
    )


def test_late_identity_conflict_rolls_back_earlier_records() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    try:
        with Session(engine) as db:
            retailer = models.Retailer(
                name="Atomicity Test Retailer",
                website="https://example.com",
            )
            db.add(retailer)
            db.flush()

            offer_product = models.Product(
                name="Existing Offer Product",
                brand="Example Brand",
                category="Computers",
            )
            matched_product = models.Product(
                name="Existing UPC Product",
                brand="Example Brand",
                category="Computers",
            )
            db.add_all([offer_product, matched_product])
            db.flush()

            db.add_all(
                [
                    models.RetailerOffer(
                        retailer_id=retailer.id,
                        product_id=offer_product.id,
                        external_product_id="conflicting-external-id",
                        retailer_sku="CONFLICT-SKU",
                    ),
                    models.ProductIdentifier(
                        product_id=matched_product.id,
                        identifier_type="EAN",
                        identifier_value="4006381333931",
                        normalized_value="4006381333931",
                        source="existing-catalogue",
                    ),
                ]
            )
            db.commit()

            first_record = _product(
                product_id="first-new-listing",
                sku="FIRST-SKU",
                upc="012345678905",
                name="Product Created Before Conflict",
                manufacturer_part_number="FIRST-MPN",
            )
            conflicting_record = _product(
                product_id="conflicting-external-id",
                sku="CONFLICT-SKU",
                upc="4006381333931",
                name="Product With Conflicting Identity",
            )

            try:
                import_rakuten_catalog(
                    db,
                    _catalog(first_record, conflicting_record),
                    retailer.id,
                )
            except ValueError as exc:
                assert "identity conflicts" in str(exc)
            else:
                raise AssertionError("Expected the conflicting offer identity to abort import")

            # The first record was flushed before the second record failed.
            # Atomicity requires its product, offer, and price to be rolled back.
            assert db.query(models.Product).count() == 2
            assert db.query(models.RetailerOffer).count() == 1
            assert db.query(models.ProductPrice).count() == 0
            assert db.query(models.ProductIdentifier).count() == 1

            existing_offer = db.query(models.RetailerOffer).one()
            assert existing_offer.product_id == offer_product.id
            assert existing_offer.external_product_id == "conflicting-external-id"
            assert (
                db.query(models.Product)
                .filter_by(name="Product Created Before Conflict")
                .count()
                == 0
            )
    finally:
        engine.dispose()
