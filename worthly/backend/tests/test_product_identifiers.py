import sys
from pathlib import Path
from typing import Literal

import pytest
from pydantic import ValidationError

backend_root = Path(__file__).resolve().parent
while not (backend_root / "identifier_utils.py").is_file() and backend_root != backend_root.parent:
    backend_root = backend_root.parent
sys.path.insert(0, str(backend_root))
from identifier_utils import has_valid_gtin_check_digit, normalize_identifier  # noqa: E402
from schemas import ProductIdentifierCreate  # noqa: E402

IdentifierType = Literal["GTIN", "UPC", "EAN", "MPN", "ASIN", "ISBN"]


@pytest.mark.parametrize(
    ("identifier_type", "identifier_value"),
    [
        ("GTIN", "00012345600012"),
        ("UPC", "012345678905"),
        ("EAN", "4006381333931"),
        ("ASIN", "B000123456"),
        ("ISBN", "9780306406157"),
        ("ISBN", "0306406152"),
        ("ISBN", "080442957X"),
        ("MPN", "RTX-4090"),
    ],
)
def test_accepts_supported_product_identifiers(
    identifier_type: IdentifierType, identifier_value: str
):
    identifier = ProductIdentifierCreate(
        identifier_type=identifier_type,
        identifier_value=identifier_value,
    )

    assert identifier.identifier_type == identifier_type
    assert identifier.identifier_value == identifier_value


@pytest.mark.parametrize(
    ("identifier_type", "identifier_value"),
    [
        ("GTIN", "12345"),
        ("UPC", "12345678901"),
        ("EAN", "123456789012"),
        ("ASIN", "NOT-AN-ASIN"),
        ("ISBN", "123456789"),
        ("ISBN", "0306406153"),
    ],
)
def test_rejects_malformed_product_identifiers(
    identifier_type: IdentifierType, identifier_value: str
):
    with pytest.raises(ValidationError):
        ProductIdentifierCreate(
            identifier_type=identifier_type,
            identifier_value=identifier_value,
        )


def test_rejects_unknown_identifier_type():
    from typing import Any, cast

    with pytest.raises(ValidationError):
        ProductIdentifierCreate(
            identifier_type=cast(Any, "SKU"),
            identifier_value="ABC-123",
        )


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("96385074", True),
        ("012345678905", True),
        ("4006381333931", True),
        ("00012345600012", True),
        ("96385075", False),
        ("012345678904", False),
        ("4006381333932", False),
        ("00012345600013", False),
        ("1234567", False),
        ("123456789", False),
        ("12345678901", False),
        ("123456789012345", False),
        ("400638133393A", False),
    ],
)
def test_gtin_check_digit_validation(value: str, expected: bool):
    assert has_valid_gtin_check_digit(value) is expected


def test_normalizes_whitespace_and_hyphens_without_removing_letters():
    assert normalize_identifier(" ASUS ROG-STRIX ") == "ASUSROGSTRIX"
    assert normalize_identifier("B0S0 123-456") == "B0S0123456"


def test_accepts_formatted_upc_with_spaces_and_hyphens():
    identifier = ProductIdentifierCreate(
        identifier_type="UPC",
        identifier_value="0123 4567-8905",
    )
    assert identifier.identifier_value == "0123 4567-8905"


@pytest.mark.database
def test_product_identifier_is_idempotent_for_same_product():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import crud
    import models
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        product = models.Product(name="Example GPU", category="Graphics Cards")
        session.add(product)
        session.commit()

        payload = ProductIdentifierCreate(
            identifier_type="GTIN",
            identifier_value="4006381333931",
        )
        first = crud.create_product_identifier(session, product.id, payload)
        second = crud.create_product_identifier(session, product.id, payload)

        assert first is not None
        assert second is not None
        assert first.id == second.id
        assert session.query(models.ProductIdentifier).count() == 1
    finally:
        session.close()
        engine.dispose()


@pytest.mark.database
def test_globally_unique_identifier_cannot_be_assigned_to_two_products():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import crud
    import models
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        first_product = models.Product(name="Product One", category="Electronics")
        second_product = models.Product(name="Product Two", category="Electronics")
        session.add_all([first_product, second_product])
        session.commit()

        payload = ProductIdentifierCreate(
            identifier_type="EAN",
            identifier_value="4006381333931",
        )
        first = crud.create_product_identifier(session, first_product.id, payload)
        collision = crud.create_product_identifier(session, second_product.id, payload)

        assert first is not None
        assert collision is None
        assert session.query(models.ProductIdentifier).count() == 1
    finally:
        session.close()
        engine.dispose()


@pytest.mark.database
def test_mpn_can_be_reused_by_different_products():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import crud
    import models
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        products = [
            models.Product(name="Component A", category="Components"),
            models.Product(name="Component B", category="Components"),
        ]
        session.add_all(products)
        session.commit()

        payload = ProductIdentifierCreate(
            identifier_type="MPN",
            identifier_value="RTX-4090",
        )
        created = [
            crud.create_product_identifier(session, product.id, payload) for product in products
        ]

        assert created[0] is not None
        assert created[1] is not None
        assert created[0].product_id != created[1].product_id
        assert session.query(models.ProductIdentifier).count() == 2
    finally:
        session.close()
        engine.dispose()


@pytest.mark.database
def test_gtin_upc_and_ean_share_one_global_identifier_namespace():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import crud
    import models
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        first_product = models.Product(name="Identifier Product One", category="Electronics")
        second_product = models.Product(name="Identifier Product Two", category="Electronics")
        session.add_all([first_product, second_product])
        session.commit()

        ean = ProductIdentifierCreate(
            identifier_type="EAN",
            identifier_value="4006381333931",
        )
        gtin_alias = ProductIdentifierCreate(
            identifier_type="GTIN",
            identifier_value="4006381333931",
        )

        first = crud.create_product_identifier(session, first_product.id, ean)
        same_product_alias = crud.create_product_identifier(session, first_product.id, gtin_alias)
        cross_product_collision = crud.create_product_identifier(
            session, second_product.id, gtin_alias
        )

        assert first is not None
        assert same_product_alias is not None
        assert same_product_alias.id == first.id
        assert cross_product_collision is None
        assert session.query(models.ProductIdentifier).count() == 1
    finally:
        session.close()
        engine.dispose()


@pytest.mark.database
def test_database_rejects_cross_type_gtin_family_duplicates():
    from sqlalchemy import create_engine
    from sqlalchemy.exc import IntegrityError
    from sqlalchemy.orm import sessionmaker

    import models
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        products = [
            models.Product(name="Unique Product One", category="Electronics"),
            models.Product(name="Unique Product Two", category="Electronics"),
        ]
        session.add_all(products)
        session.flush()
        session.add(
            models.ProductIdentifier(
                product_id=products[0].id,
                identifier_type="EAN",
                identifier_value="4006381333931",
                normalized_value="4006381333931",
                source="test",
            )
        )
        session.commit()

        session.add(
            models.ProductIdentifier(
                product_id=products[1].id,
                identifier_type="GTIN",
                identifier_value="4006381333931",
                normalized_value="4006381333931",
                source="test",
            )
        )
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
    finally:
        session.close()
        engine.dispose()


@pytest.mark.database
@pytest.mark.parametrize(
    ("identifier_type", "identifier_value"),
    [
        ("ASIN", "B000123456"),
        ("ISBN", "0306406152"),
    ],
)
def test_asin_and_isbn_are_globally_unique_across_products(
    identifier_type: IdentifierType, identifier_value: str
):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import crud
    import models
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        products = [
            models.Product(name="Global Identifier One", category="Books"),
            models.Product(name="Global Identifier Two", category="Books"),
        ]
        session.add_all(products)
        session.commit()
        payload = ProductIdentifierCreate(
            identifier_type=identifier_type,
            identifier_value=identifier_value,
        )

        first = crud.create_product_identifier(session, products[0].id, payload)
        duplicate = crud.create_product_identifier(session, products[1].id, payload)

        assert first is not None
        assert duplicate is None
        assert session.query(models.ProductIdentifier).count() == 1
    finally:
        session.close()
        engine.dispose()


@pytest.mark.database
def test_create_identifier_returns_none_for_missing_product():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import crud
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()
    try:
        payload = ProductIdentifierCreate(
            identifier_type="GTIN",
            identifier_value="4006381333931",
        )
        assert crud.create_product_identifier(session, 999999, payload) is None
    finally:
        session.close()
        engine.dispose()


@pytest.mark.database
def test_create_identifier_rolls_back_integrity_race():
    from sqlalchemy import create_engine, event
    from sqlalchemy.orm import Session, sessionmaker

    import crud
    import models
    from database import Base

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session: Session = sessionmaker(bind=engine)()
    try:
        product = models.Product(name="Race Product", category="Electronics")
        session.add(product)
        session.commit()

        def inject_competing_insert(
            current: Session, flush_context: object, instances: object
        ) -> None:
            if current.info.get("duplicate_injected"):
                return
            pending = next(
                (
                    item
                    for item in current.new
                    if isinstance(item, models.ProductIdentifier)
                ),
                None,
            )
            if pending is None:
                return
            current.info["duplicate_injected"] = True
            current.add(
                models.ProductIdentifier(
                    product_id=pending.product_id,
                    identifier_type=pending.identifier_type,
                    identifier_value=pending.identifier_value,
                    normalized_value=pending.normalized_value,
                    source="concurrent-import",
                )
            )

        event.listen(session, "before_flush", inject_competing_insert)
        result = crud.create_product_identifier(
            session,
            product.id,
            ProductIdentifierCreate(
                identifier_type="GTIN",
                identifier_value="4006381333931",
            ),
        )
        event.remove(session, "before_flush", inject_competing_insert)

        assert result is None
        assert session.query(models.ProductIdentifier).count() == 0
        assert session.info["duplicate_injected"] is True
    finally:
        session.close()
        engine.dispose()


def test_rejects_isbn_13_with_invalid_gs1_check_digit():
    with pytest.raises(ValidationError, match="ISBN-13 has an invalid GS1 check digit"):
        ProductIdentifierCreate(
            identifier_type="ISBN",
            identifier_value="9780306406158",
        )
