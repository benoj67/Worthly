from decimal import Decimal

import pytest

from rakuten_feed import parse_product_catalog


def _record(*, sale_price="89.99", retail_price="99.99", upc="012345678905"):
    fields = [
        "123", "Example Laptop", "SKU-123", "Computers", "Laptops",
        "https://example.com/product", "https://example.com/image.jpg",
        "https://click.example/affiliate", "Short description", "Long description",
        "", "", sale_price, retail_price, "", "", "Example Brand", "",
        "laptop~~computer", "MPN-123", "Example Manufacturer", "Free shipping",
        "in-stock", upc, "40", "CAD", "", "<img />",
    ]
    fields.extend([""] * 10)
    return "|".join(fields)


def test_parse_full_catalog_and_choose_sale_price():
    source = (
        "HDR|12345|Newegg Canada|12/21/2026 10:00:00\n"
        + _record()
        + "\nTRL|1\n"
    )

    catalog = parse_product_catalog(source)

    assert catalog.merchant_id == "12345"
    assert catalog.merchant_name == "Newegg Canada"
    assert catalog.declared_product_count == 1
    assert catalog.products[0].name == "Example Laptop"
    assert catalog.products[0].price == Decimal("89.99")
    assert catalog.products[0].retail_price == Decimal("99.99")
    assert catalog.products[0].currency == "CAD"
    assert catalog.products[0].upc == "012345678905"


def test_full_catalog_rejects_wrong_trailer_count():
    source = "HDR|12345|Newegg Canada|now\n" + _record() + "\nTRL|2\n"

    with pytest.raises(ValueError, match="declares 2 products"):
        parse_product_catalog(source)


def test_delta_catalog_reads_modification_flag():
    record = _record() + "|U"
    source = "HDR|12345|Newegg Canada|now\n" + record + "\nTRL|1\n"

    catalog = parse_product_catalog(source, is_delta=True)

    assert catalog.products[0].modification == "U"


def test_delta_catalog_rejects_unknown_modification():
    record = _record() + "|X"
    source = "HDR|12345|Newegg Canada|now\n" + record + "\nTRL|1\n"

    with pytest.raises(ValueError, match="invalid modification"):
        parse_product_catalog(source, is_delta=True)
