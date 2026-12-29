import os
import sys
from collections.abc import Iterator
from decimal import Decimal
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


def test_create_product_is_idempotent_for_matching_name_brand_and_model(db: Session):
    original = crud.create_product(
        db,
        schemas.ProductCreate(
            name="Example Laptop",
            brand="Example",
            category="Computers",
            model_number="EX-100",
        ),
    )

    duplicate = crud.create_product(
        db,
        schemas.ProductCreate(
            name="example laptop",
            brand="example",
            category="Computers",
            model_number="ex-100",
        ),
    )

    assert duplicate.id == original.id
    assert db.query(models.Product).count() == 1


def test_create_product_does_not_merge_different_brands(db: Session):
    crud.create_product(
        db,
        schemas.ProductCreate(name="Wireless Mouse", brand="Brand A", category="Accessories"),
    )
    second = crud.create_product(
        db,
        schemas.ProductCreate(name="Wireless Mouse", brand="Brand B", category="Accessories"),
    )

    assert db.query(models.Product).count() == 2
    assert second.brand == "Brand B"


def test_create_product_price_rejects_missing_product_or_retailer(db: Session):
    price = schemas.ProductPriceCreate(
        product_id=999,
        retailer_id=999,
        price=Decimal("19.99"),
    )

    assert crud.create_product_price(db, price) is None
    assert db.query(models.ProductPrice).count() == 0


def test_create_product_price_deduplicates_unchanged_observations(db: Session):
    product = models.Product(name="USB Cable", category="Accessories")
    retailer = models.Retailer(name="Example Retailer")
    db.add_all([product, retailer])
    db.commit()

    price = schemas.ProductPriceCreate(
        product_id=product.id,
        retailer_id=retailer.id,
        price=Decimal("12.99"),
        currency="cad",
        product_url="https://example.com/usb-cable",
    )

    first = crud.create_product_price(db, price)
    repeated = crud.create_product_price(db, price)

    assert first is not None
    assert repeated is not None
    assert repeated.id == first.id
    assert repeated.currency == "CAD"
    assert db.query(models.ProductPrice).count() == 1


@pytest.mark.parametrize(
    ("updated_price", "updated_currency", "in_stock"),
    [
        (Decimal("14.99"), "CAD", True),
        (Decimal("12.99"), "USD", True),
        (Decimal("12.99"), "CAD", False),
    ],
)
def test_create_product_price_records_meaningful_changes(
    db: Session,
    updated_price: Decimal,
    updated_currency: str,
    in_stock: bool,
):
    product = models.Product(name="USB Cable", category="Accessories")
    retailer = models.Retailer(name="Example Retailer")
    db.add_all([product, retailer])
    db.commit()

    original = schemas.ProductPriceCreate(
        product_id=product.id,
        retailer_id=retailer.id,
        price=Decimal("12.99"),
        currency="CAD",
        in_stock=True,
    )
    first = crud.create_product_price(db, original)
    changed = crud.create_product_price(
        db,
        schemas.ProductPriceCreate(
            product_id=product.id,
            retailer_id=retailer.id,
            price=updated_price,
            currency=updated_currency,
            in_stock=in_stock,
        ),
    )

    assert first is not None
    assert changed is not None
    assert changed.id != first.id
    assert db.query(models.ProductPrice).count() == 2
    assert changed.price == updated_price
    assert changed.currency == updated_currency
    assert changed.in_stock is in_stock


def test_get_products_supports_category_sort_and_filters(db: Session):
    db.add_all(
        [
            models.Product(name="Zebra Mouse", brand="Brand Z", category="Accessories"),
            models.Product(name="Alpha Keyboard", brand="Brand A", category="Accessories"),
            models.Product(name="Graphics Card", brand="Brand G", category="Computers"),
        ]
    )
    db.commit()

    by_category = crud.get_products(db, category="Accessories", sort_by="category")
    by_name = crud.get_products(db, search="Brand A", sort_by="name")
    newest = crud.get_products(db, sort_by="newest")

    assert [product.name for product in by_category] == ["Alpha Keyboard", "Zebra Mouse"]
    assert [product.name for product in by_name] == ["Alpha Keyboard"]
    assert newest[0].name == "Graphics Card"


def test_create_retailer_returns_existing_case_insensitive_match(db: Session):
    original = crud.create_retailer(
        db,
        schemas.RetailerCreate(name="Example Retailer", website="https://example.com"),
    )
    duplicate = crud.create_retailer(
        db,
        schemas.RetailerCreate(name="example retailer", website="https://updated.example"),
    )

    assert duplicate.id == original.id
    assert db.query(models.Retailer).count() == 1
    assert duplicate.website == "https://example.com"


def test_product_deal_score_returns_none_without_price_history(db: Session):
    product = models.Product(name="Unpriced Product", category="Electronics")
    db.add(product)
    db.commit()

    assert crud.get_product_deal_score(db, product.id) is None


def test_database_module_fails_fast_without_database_url(monkeypatch: pytest.MonkeyPatch):
    import database

    source_path = Path(database.__file__)
    source = source_path.read_text(encoding="utf-8")
    original_getenv = os.getenv

    def missing_database_url(key: str, default: str | None = None) -> str | None:
        if key == "DATABASE_URL":
            return None
        return original_getenv(key, default)

    monkeypatch.setattr(os, "getenv", missing_database_url)
    namespace: dict[str, object] = {"__name__": "database_without_url"}
    with pytest.raises(RuntimeError, match="DATABASE_URL is missing"):
        exec(compile(source, str(source_path), "exec"), namespace)


