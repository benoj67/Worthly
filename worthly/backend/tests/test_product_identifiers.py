import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from schemas import ProductIdentifierCreate


@pytest.mark.parametrize(
    ("identifier_type", "identifier_value"),
    [
        ("GTIN", "00012345600012"),
        ("UPC", "012345678905"),
        ("EAN", "4006381333931"),
        ("ASIN", "B000123456"),
        ("ISBN", "9780306406157"),
        ("ISBN", "0306406152"),
        ("MPN", "RTX-4090"),
    ],
)
def test_accepts_supported_product_identifiers(identifier_type, identifier_value):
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
    ],
)
def test_rejects_malformed_product_identifiers(identifier_type, identifier_value):
    with pytest.raises(ValidationError):
        ProductIdentifierCreate(
            identifier_type=identifier_type,
            identifier_value=identifier_value,
        )


def test_rejects_unknown_identifier_type():
    with pytest.raises(ValidationError):
        ProductIdentifierCreate(
            identifier_type="SKU",
            identifier_value="ABC-123",
        )
