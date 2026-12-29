import asyncio
import gzip
import os
from collections.abc import Iterator
from typing import Any

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("WORTHLY_ADMIN_TOKEN", "test-admin-token")

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from starlette.requests import Request
from starlette.types import Message, Scope

import models
from database import Base
from main import import_rakuten_feed_endpoint, preview_rakuten_feed_endpoint


@pytest.fixture
def db() -> Iterator[tuple[Session, models.Retailer]]:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session: Session = sessionmaker(bind=engine)()
    retailer = models.Retailer(name="Newegg Canada", website="https://www.newegg.ca")
    session.add(retailer)
    session.commit()
    try:
        yield session, retailer
    finally:
        session.close()
        engine.dispose()


def make_feed() -> bytes:
    fields = [
        "merchant-product-1",
        "Example Laptop",
        "SKU-1",
        "Computers",
        "Laptops",
        "https://example.ca/product",
        "https://example.ca/image.jpg",
        "https://click.example/offer",
        "Short description",
        "Long description",
        "",
        "",
        "899.99",
        "999.99",
        "",
        "",
        "Example Brand",
        "",
        "laptop",
        "MODEL-1",
        "Example Manufacturer",
        "Free shipping",
        "in-stock",
        "012345678905",
        "40",
        "CAD",
        "",
        "<img />",
    ]
    fields.extend([""] * 10)
    return (
        "HDR|12345|Newegg Canada|2026-12-21T10:00:00Z\n" + "|".join(fields) + "\nTRL|1\n"
    ).encode()


def make_request(body: bytes) -> Request:
    sent = False

    async def receive() -> Message:
        nonlocal sent
        if sent:
            return {"type": "http.request", "body": b"", "more_body": False}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    scope: Scope = {
        "type": "http",
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/",
        "raw_path": b"/",
        "query_string": b"",
        "headers": [],
        "client": ("test", 1),
        "server": ("test", 80),
    }
    return Request(scope, receive)


def call_preview(
    db: Session, retailer_id: int, body: bytes, expected_mid: str = "12345"
) -> dict[str, Any]:
    return asyncio.run(
        preview_rakuten_feed_endpoint(
            retailer_id=retailer_id,
            request=make_request(body),
            expected_merchant_id=expected_mid,
            is_delta=False,
            db=db,
            _=True,
        )
    )


def test_preview_validates_feed_and_does_not_write_to_database(db: tuple[Session, models.Retailer]):
    session, retailer = db
    result = call_preview(session, retailer.id, make_feed())

    assert result["valid"] is True
    assert result["merchant_id"] == "12345"
    assert result["retailer_name"] == "Newegg Canada"
    assert result["record_count"] == 1
    assert result["records_with_price"] == 1
    assert result["records_with_upc"] == 1
    assert result["records_with_mpn"] == 1
    assert result["currencies"] == {"CAD": 1}
    assert result["database_changed"] is False
    assert session.query(models.Product).count() == 0
    assert session.query(models.RetailerOffer).count() == 0
    assert session.query(models.ProductPrice).count() == 0


def test_preview_accepts_gzip_feed(db: tuple[Session, models.Retailer]):
    session, retailer = db
    result = call_preview(session, retailer.id, gzip.compress(make_feed()))
    assert result["record_count"] == 1


def test_preview_rejects_advertiser_id_mismatch(db: tuple[Session, models.Retailer]):
    session, retailer = db
    with pytest.raises(HTTPException) as error:
        call_preview(session, retailer.id, make_feed(), expected_mid="wrong")
    assert error.value.status_code == 400
    assert "does not match" in error.value.detail
    assert session.query(models.Product).count() == 0


def test_preview_rejects_unknown_retailer(db: tuple[Session, models.Retailer]):
    session, _ = db
    with pytest.raises(HTTPException) as error:
        call_preview(session, 9999, make_feed())
    assert error.value.status_code == 400
    assert "retailer does not exist" in error.value.detail


def test_preview_rejects_invalid_trailer_without_database_writes(
    db: tuple[Session, models.Retailer],
):
    session, retailer = db
    invalid = make_feed().replace(b"TRL|1", b"TRL|2")
    with pytest.raises(HTTPException) as error:
        call_preview(session, retailer.id, invalid)
    assert error.value.status_code == 400
    assert "declares 2 products" in error.value.detail
    assert session.query(models.Product).count() == 0


def test_preview_rejects_oversized_stream_before_buffering_entire_upload(
    db: tuple[Session, models.Retailer], monkeypatch: pytest.MonkeyPatch
):
    session, retailer = db
    monkeypatch.setattr("main.MAX_RAKUTEN_FEED_BYTES", 4)

    with pytest.raises(HTTPException) as error:
        call_preview(session, retailer.id, b"12345")

    assert error.value.status_code == 413
    assert session.query(models.Product).count() == 0


def test_import_rejects_oversized_stream_before_buffering_entire_upload(
    db: tuple[Session, models.Retailer], monkeypatch: pytest.MonkeyPatch
):
    session, retailer = db
    monkeypatch.setattr("main.MAX_RAKUTEN_FEED_BYTES", 4)

    with pytest.raises(HTTPException) as error:
        asyncio.run(
            import_rakuten_feed_endpoint(
                retailer_id=retailer.id,
                request=make_request(b"12345"),
                expected_merchant_id="12345",
                is_delta=False,
                db=session,
                _=True,
            )
        )

    assert error.value.status_code == 413
    assert error.value.detail == "Feed exceeds the 25 MB upload limit."
    assert session.query(models.Product).count() == 0
