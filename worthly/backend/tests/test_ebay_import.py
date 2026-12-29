import os
import sys
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

import crud
import models
import schemas


def make_session() -> Session:
    engine = create_engine("sqlite:///:memory:")
    models.Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)()


def listing(**overrides: Any) -> schemas.EbayListingImport:
    values: dict[str, Any] = {
        "item_id": "v1|12345|0",
        "title": "Example Laptop",
        "price": "899.99",
        "currency": "CAD",
        "buying_options": ["FIXED_PRICE"],
        "item_url": "https://www.ebay.ca/itm/12345",
        "affiliate_url": "https://www.ebay.ca/itm/12345?mkcid=1",
        "image_url": "https://i.ebayimg.com/images/example.jpg",
        "condition": "New",
        "seller": "trusted-seller",
        "shipping_cost": "0.00",
    }
    values.update(overrides)
    return schemas.EbayListingImport(**values)


def test_import_creates_product_offer_and_price():
    db = make_session()
    result = crud.import_ebay_listing(db, listing())

    product = db.query(models.Product).one()
    retailer = db.query(models.Retailer).one()
    offer = db.query(models.RetailerOffer).one()
    price = db.query(models.ProductPrice).one()

    assert result["created"] is True
    assert product.name == "Example Laptop"
    assert product.image_url == "https://i.ebayimg.com/images/example.jpg"
    assert retailer.name == "eBay Canada"
    assert offer.external_product_id == "v1|12345|0"
    assert offer.buy_url is not None
    assert offer.buy_url.startswith("https://www.ebay.ca/")
    assert price.price == Decimal("899.99")
    assert price.currency == "CAD"
    assert price.offer_id == offer.id
    db.close()


def test_reimport_is_idempotent_and_records_only_changed_prices():
    db = make_session()
    first = crud.import_ebay_listing(db, listing())
    second = crud.import_ebay_listing(db, listing())
    assert first["offer_id"] == second["offer_id"]
    assert second["price_recorded"] is False
    assert db.query(models.Product).count() == 1
    assert db.query(models.RetailerOffer).count() == 1
    assert db.query(models.ProductPrice).count() == 1

    offer = db.query(models.RetailerOffer).one()
    offer.source_updated_at = datetime.now(UTC) - timedelta(days=2)
    db.commit()

    third = crud.import_ebay_listing(db, listing(price="849.99"))
    assert third["price_recorded"] is True
    assert db.query(models.ProductPrice).count() == 2
    source_updated_at = offer.source_updated_at
    assert source_updated_at is not None
    assert source_updated_at > datetime.now(UTC).replace(tzinfo=None) - timedelta(minutes=1)
    db.close()


def test_distinct_ebay_listings_are_not_merged_by_title_alone():
    db = make_session()
    first = crud.import_ebay_listing(db, listing())
    second = crud.import_ebay_listing(
        db,
        listing(item_id="v1|67890|0", seller="another-seller", price="879.99"),
    )
    assert first["product_id"] != second["product_id"]
    assert db.query(models.Product).count() == 2
    assert db.query(models.RetailerOffer).count() == 2
    assert db.query(models.ProductPrice).count() == 2
    assert {p.category for p in db.query(models.Product).all()} == {"Uncategorized"}
    db.close()


def test_different_listings_with_same_verified_gtin_share_product():
    db = make_session()
    first = crud.import_ebay_listing(db, listing(gtin="012345678905"))
    second = crud.import_ebay_listing(
        db,
        listing(
            item_id="v1|67890|0",
            title="Different seller title for same item",
            seller="another-seller",
            price="879.99",
            gtin="012345678905",
        ),
    )
    assert first["product_id"] == second["product_id"]
    assert db.query(models.Product).count() == 1
    assert db.query(models.RetailerOffer).count() == 2
    assert db.query(models.ProductPrice).count() == 2
    identifier = db.query(models.ProductIdentifier).one()
    assert identifier.identifier_type == "GTIN"
    assert identifier.normalized_value == "012345678905"
    assert identifier.source == "eBay Browse API"
    db.close()


def test_gtin_conflict_does_not_relink_an_existing_offer():
    db = make_session()
    first = crud.import_ebay_listing(db, listing(gtin="012345678905"))
    second = crud.import_ebay_listing(
        db,
        listing(item_id="v1|67890|0", gtin="012345678912"),
    )
    assert first["product_id"] != second["product_id"]

    try:
        crud.import_ebay_listing(db, listing(item_id="v1|67890|0", gtin="012345678905"))
    except ValueError as error:
        assert "conflicts with its existing product link" in str(error)
    else:
        raise AssertionError("A GTIN conflict must not relink an existing offer")

    offer = (
        db.query(models.RetailerOffer)
        .filter(models.RetailerOffer.external_product_id == "v1|67890|0")
        .one()
    )
    assert offer.product_id == second["product_id"]
    db.close()


def test_existing_offer_cannot_acquire_a_different_gtin():
    db = make_session()
    first = crud.import_ebay_listing(db, listing(gtin="012345678905"))

    try:
        crud.import_ebay_listing(
            db,
            listing(gtin="9780306406157", price="879.99"),
        )
    except ValueError as error:
        assert "conflicts with its existing product identifiers" in str(error)
    else:
        raise AssertionError("An existing offer must not change to a different GTIN")

    product = db.query(models.Product).filter(models.Product.id == first["product_id"]).one()
    identifiers = (
        db.query(models.ProductIdentifier)
        .filter(models.ProductIdentifier.product_id == product.id)
        .all()
    )
    assert [identifier.normalized_value for identifier in identifiers] == ["012345678905"]
    assert db.query(models.ProductPrice).count() == 1
    db.close()


def test_reimport_does_not_overwrite_canonical_product_title_or_image():
    db = make_session()
    first = crud.import_ebay_listing(db, listing())
    crud.import_ebay_listing(
        db,
        listing(
            title="Seller changed the listing title",
            image_url="https://i.ebayimg.com/images/updated.jpg",
        ),
    )
    product = db.query(models.Product).filter(models.Product.id == first["product_id"]).one()
    assert product.name == "Example Laptop"
    assert product.image_url == "https://i.ebayimg.com/images/example.jpg"
    db.close()


def test_import_rejects_non_ebay_listing_urls():
    try:
        listing(item_url="https://example.com/fake-listing")
    except ValueError:
        return
    raise AssertionError("A non-eBay listing URL should be rejected")


def test_import_rejects_auction_only_listings():
    try:
        listing(buying_options=["AUCTION"])
    except ValueError:
        return
    raise AssertionError("Auction listings must not be imported as fixed prices")


def test_gtin_import_rejects_invalid_gs1_check_digit():
    try:
        listing(gtin="012345678906")
    except ValueError as error:
        assert "GS1 check digit" in str(error)
    else:
        raise AssertionError("An invalid GTIN check digit must be rejected")


def test_product_identifiers_validate_gs1_check_digits():
    valid = schemas.ProductIdentifierCreate(
        identifier_type="UPC",
        identifier_value="012345678905",
    )
    assert valid.identifier_value == "012345678905"

    try:
        schemas.ProductIdentifierCreate(
            identifier_type="UPC",
            identifier_value="012345678906",
        )
    except ValueError as error:
        assert "GS1 check digit" in str(error)
    else:
        raise AssertionError("An invalid UPC check digit must be rejected")

    isbn = schemas.ProductIdentifierCreate(
        identifier_type="ISBN",
        identifier_value="9780306406157",
    )
    assert isbn.identifier_value == "9780306406157"


def test_ebay_import_reuses_existing_upc_identifier_for_gtin_match():
    db = make_session()
    product = models.Product(
        name="Existing UPC Product",
        brand="Example Brand",
        category="Computers",
    )
    db.add(product)
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type="UPC",
            identifier_value="012345678905",
            normalized_value="012345678905",
            source="existing-retailer-feed",
        )
    )
    db.commit()

    result = crud.import_ebay_listing(db, listing(gtin="012345678905"))

    identifiers = (
        db.query(models.ProductIdentifier)
        .filter(models.ProductIdentifier.normalized_value == "012345678905")
        .all()
    )
    assert result["product_id"] == product.id
    assert len(identifiers) == 1
    assert identifiers[0].identifier_type == "UPC"
    assert db.query(models.RetailerOffer).count() == 1
    assert db.query(models.ProductPrice).count() == 1
    db.close()


def test_import_rejects_gtin_already_assigned_to_multiple_products():
    db = make_session()
    first = models.Product(name="First GTIN Product", category="Electronics")
    second = models.Product(name="Second GTIN Product", category="Electronics")
    db.add_all([first, second])
    db.flush()
    db.execute(text("DROP INDEX uq_product_identifiers_global"))
    db.execute(text("DROP INDEX uq_product_identifiers_gtin_family"))
    db.add_all(
        [
            models.ProductIdentifier(
                product_id=first.id,
                identifier_type="GTIN",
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

    with pytest.raises(ValueError, match="associated with conflicting catalogue products"):
        crud.import_ebay_listing(db, listing(gtin="012345678905"))
    db.rollback()
    db.close()


def test_existing_ebay_offer_linked_to_missing_product_is_rejected():
    db = make_session()
    retailer = models.Retailer(name="eBay Canada", website="https://www.ebay.ca")
    db.add(retailer)
    db.flush()
    db.add(
        models.RetailerOffer(
            retailer_id=retailer.id,
            product_id=999999,
            external_product_id="v1|12345|0",
        )
    )
    db.commit()

    with pytest.raises(ValueError, match="linked to a missing product"):
        crud.import_ebay_listing(db, listing())
    db.rollback()
    db.close()


def test_existing_ebay_offer_rejects_a_different_product_gtin():
    db = make_session()
    product = models.Product(name="Existing GTIN Product", category="Electronics")
    retailer = models.Retailer(name="eBay Canada", website="https://www.ebay.ca")
    db.add_all([product, retailer])
    db.flush()
    db.add(
        models.ProductIdentifier(
            product_id=product.id,
            identifier_type="EAN",
            identifier_value="4006381333931",
            normalized_value="4006381333931",
            source="existing-feed",
        )
    )
    db.add(
        models.RetailerOffer(
            retailer_id=retailer.id,
            product_id=product.id,
            external_product_id="v1|12345|0",
        )
    )
    db.commit()

    with pytest.raises(ValueError, match="conflicts with its existing product identifiers"):
        crud.import_ebay_listing(db, listing(gtin="012345678905"))
    db.rollback()
    db.close()


def test_existing_ebay_product_is_enriched_when_its_image_is_missing():
    db = make_session()
    product = models.Product(name="Existing Product", category="Electronics", image_url=None)
    retailer = models.Retailer(name="eBay Canada", website="https://www.ebay.ca")
    db.add_all([product, retailer])
    db.flush()
    db.add(
        models.RetailerOffer(
            retailer_id=retailer.id,
            product_id=product.id,
            external_product_id="v1|12345|0",
        )
    )
    db.commit()

    result = crud.import_ebay_listing(db, listing(image_url="https://i.ebayimg.com/new.jpg"))
    db.refresh(product)

    assert result["product_id"] == product.id
    assert product.image_url == "https://i.ebayimg.com/new.jpg"
    db.close()


def test_ebay_import_rolls_back_when_price_commit_fails(monkeypatch: pytest.MonkeyPatch):
    db = make_session()
    rollback_called = False
    original_rollback = db.rollback

    def fail_commit() -> None:
        raise IntegrityError("INSERT product_prices", {}, RuntimeError("duplicate price"))

    def tracked_rollback() -> None:
        nonlocal rollback_called
        rollback_called = True
        original_rollback()

    monkeypatch.setattr(db, "commit", fail_commit)
    monkeypatch.setattr(db, "rollback", tracked_rollback)

    with pytest.raises(IntegrityError, match="duplicate price"):
        crud.import_ebay_listing(db, listing())

    assert rollback_called is True
    assert db.query(models.Product).count() == 0
    assert db.query(models.RetailerOffer).count() == 0
    db.close()


@pytest.mark.parametrize(
    "payload",
    [
        {"affiliate_url": None, "image_url": None, "gtin": None},
        {"currency": "C4D"},
        {"gtin": "12345"},
    ],
)
def test_ebay_listing_schema_validates_optional_fields_and_currency(payload: dict[str, Any]):
    if payload == {"affiliate_url": None, "image_url": None, "gtin": None}:
        result = listing(**payload)
        assert result.affiliate_url is None
        assert result.image_url is None
        assert result.gtin is None
        return

    with pytest.raises(ValueError):
        listing(**payload)


def test_reimport_with_matching_gtin_keeps_existing_product_identifiers():
    db = make_session()
    first = crud.import_ebay_listing(db, listing(gtin="4006381333931"))
    second = crud.import_ebay_listing(db, listing(gtin="4006381333931"))

    assert first["product_id"] == second["product_id"]
    assert db.query(models.Product).count() == 1
    assert db.query(models.ProductIdentifier).count() == 1
    db.close()
