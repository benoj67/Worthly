# pyright: reportPrivateUsage=false
from decimal import Decimal
from io import StringIO

import pytest

from rakuten_feed import _feed_url, _price, parse_product_catalog


def _record(
    *, sale_price: str = "89.99", retail_price: str = "99.99", upc: str = "012345678905"
) -> str:
    fields = [
        "123",
        "Example Laptop",
        "SKU-123",
        "Computers",
        "Laptops",
        "https://example.com/product",
        "https://example.com/image.jpg",
        "https://click.example/affiliate",
        "Short description",
        "Long description",
        "",
        "",
        sale_price,
        retail_price,
        "",
        "",
        "Example Brand",
        "",
        "laptop~~computer",
        "MPN-123",
        "Example Manufacturer",
        "Free shipping",
        "in-stock",
        upc,
        "40",
        "CAD",
        "",
        "<img />",
    ]
    fields.extend([""] * 10)
    return "|".join(fields)


def test_parse_full_catalog_and_choose_sale_price():
    source = "HDR|12345|Newegg Canada|12/21/2026 10:00:00\n" + _record() + "\nTRL|1\n"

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


def test_feed_requires_header_before_trailer():
    with pytest.raises(ValueError, match="trailer appeared before header"):
        parse_product_catalog("TRL|0\nHDR|12345|Merchant|now\n")


def test_feed_rejects_records_after_trailer():
    source = "HDR|12345|Merchant|now\n" + _record() + "\nTRL|1\n" + _record()
    with pytest.raises(ValueError, match="after trailer"):
        parse_product_catalog(source)


def test_feed_rejects_duplicate_product_ids():
    source = "HDR|12345|Merchant|now\n" + _record() + "\n" + _record(upc="") + "\nTRL|2\n"
    with pytest.raises(ValueError, match="duplicate product ID"):
        parse_product_catalog(source)


def test_feed_rejects_duplicate_skus():
    duplicate = _record().split("|")
    duplicate[0] = "different-product-id"
    source = "HDR|12345|Merchant|now\n" + _record() + "\n" + "|".join(duplicate) + "\nTRL|2\n"
    with pytest.raises(ValueError, match="duplicate SKU"):
        parse_product_catalog(source)


@pytest.mark.parametrize("price", ["1.999", "100000000", "-1", "NaN", "Infinity"])
def test_feed_rejects_prices_outside_database_precision(price: str):
    source = "HDR|12345|Merchant|now\n" + _record(sale_price=price) + "\nTRL|1\n"
    with pytest.raises(ValueError, match="sale price"):
        parse_product_catalog(source)


@pytest.mark.parametrize("currency", ["12A", "CA", "CADX"])
def test_feed_rejects_malformed_currency_codes(currency: str):
    fields = _record().split("|")
    fields[25] = currency
    source = "HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n"
    with pytest.raises(ValueError, match="invalid currency"):
        parse_product_catalog(source)


def test_feed_rejects_product_without_any_listing_identity():
    fields = _record().split("|")
    fields[0] = ""
    fields[2] = ""
    source = "HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n"
    with pytest.raises(ValueError, match="product ID and SKU"):
        parse_product_catalog(source)


def test_feed_accepts_prices_with_only_trailing_zeroes_beyond_cents():
    source = "HDR|12345|Merchant|now\n" + _record(sale_price="89.990") + "\nTRL|1\n"
    catalog = parse_product_catalog(source)
    assert catalog.products[0].price == Decimal("89.99")


@pytest.mark.parametrize(
    ("field_index", "value"),
    [
        (5, "javascript:alert(1)"),
        (5, "//example.com/product"),
        (5, "https://user:password@example.com/product"),
        (5, "https://example.com\\@evil.example/product"),
        (6, "http://images.example.com/item.jpg"),
        (6, "data:image/svg+xml,<svg></svg>"),
        (7, "javascript:alert(1)"),
        (7, "https://user:password@click.example/affiliate"),
    ],
)
def test_feed_rejects_unsafe_product_purchase_and_image_urls(field_index: int, value: str):
    fields = _record().split("|")
    fields[field_index] = value
    source = "HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n"

    with pytest.raises(ValueError, match="URL in Rakuten feed"):
        parse_product_catalog(source)


def test_feed_accepts_https_affiliate_redirect_on_unlisted_domain():
    fields = _record().split("|")
    fields[7] = "https://tracking.partner.example/click?url=https%3A%2F%2Fmerchant.example%2Fitem"
    source = "HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n"

    catalog = parse_product_catalog(source)

    assert catalog.products[0].buy_url == fields[7]


def test_feed_rejects_overlong_urls():
    fields = _record().split("|")
    fields[7] = "https://example.com/" + "x" * 1500
    source = "HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n"

    with pytest.raises(ValueError, match="purchase URL"):
        parse_product_catalog(source)


def test_parser_accepts_text_streams_blank_lines_and_falls_back_to_retail_price():
    fields = _record(sale_price="0", retail_price="123,45").split("|")
    fields[8] = ""
    fields[9] = "Long description only"
    source = "\n\nHDR|12345|Merchant|generated\n\n" + "|".join(fields) + "\n\nTRL|1\n"
    catalog = parse_product_catalog(StringIO(source))

    assert catalog.products[0].price == Decimal("123.45")
    assert catalog.products[0].description == "Long description only"
    assert catalog.products[0].sku == "SKU-123"


@pytest.mark.parametrize(
    ("source", "message"),
    [
        ("", "missing its header"),
        ("HDR|12345|Merchant\nTRL|0\n", "header is incomplete"),
        ("HDR|12345|Merchant|now\nHDR|12345|Merchant|later\nTRL|0\n", "multiple headers"),
        (
            "HDR|12345|Merchant|now\n" + _record() + "\nHDR|12345|Merchant|later\nTRL|1\n",
            "multiple headers",
        ),
        ("HDR|12345|Merchant|now\n", "missing its trailer"),
        ("HDR|12345|Merchant|now\nTRL|x\n", "trailer count is invalid"),
        ("HDR|12345|Merchant|now\nTRL|-1\n", "trailer count is invalid"),
        ("HDR|12345|Merchant|now\nTRL|0|extra\n", "trailer is invalid"),
        ("HDR|12345|Merchant|now\nTRL|0\nTRL|0\n", "trailer is invalid"),
    ],
)
def test_parser_rejects_invalid_headers_and_trailers(source: str, message: str):
    with pytest.raises(ValueError, match=message):
        parse_product_catalog(source)


def test_parser_rejects_short_and_unexpected_full_feed_records():
    header = "HDR|12345|Merchant|now\n"
    with pytest.raises(ValueError, match="fewer than 38 fields"):
        parse_product_catalog(header + "123|short\nTRL|1\n")
    with pytest.raises(ValueError, match="unexpected field count"):
        parse_product_catalog(header + _record() + "|extra\nTRL|1\n")


def test_parser_rejects_delta_with_unexpected_field_count():
    source = "HDR|12345|Merchant|now\n" + _record() + "\nTRL|1\n"
    with pytest.raises(ValueError, match="delta record has an unexpected field count"):
        parse_product_catalog(source, is_delta=True)


def test_parser_rejects_missing_retail_price_and_missing_product_name():
    fields = _record(retail_price="").split("|")
    with pytest.raises(ValueError, match="missing retail price"):
        parse_product_catalog("HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n")

    fields = _record().split("|")
    fields[1] = ""
    with pytest.raises(ValueError, match="missing its product name"):
        parse_product_catalog("HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n")


def test_deletion_delta_allows_missing_name_and_prices_but_keeps_identifiers():
    fields = _record(sale_price="", retail_price="").split("|")
    fields[1] = ""
    fields[0] = ""
    fields[2] = "SKU-DELETE"
    source = "HDR|12345|Merchant|now\n" + "|".join(fields) + "|D\nTRL|1\n"
    catalog = parse_product_catalog(source, is_delta=True)

    assert catalog.products[0].modification == "D"
    assert catalog.products[0].name == ""
    assert catalog.products[0].price is None
    assert catalog.products[0].product_id is None
    assert catalog.products[0].sku == "SKU-DELETE"


def test_feed_price_and_url_helpers_cover_empty_and_malformed_inputs():
    assert _price("", "sale price") is None
    assert _price("1,25", "sale price") == Decimal("1.25")
    assert _feed_url("", "product", max_length=10) == ""
    assert _feed_url("http://merchant.example/item", "product", max_length=100) == (
        "http://merchant.example/item"
    )

    with pytest.raises(ValueError, match="Invalid sale price"):
        _price("not-a-number", "sale price")
    with pytest.raises(ValueError, match="Invalid sale price"):
        _price("1E+100", "sale price")
    with pytest.raises(ValueError, match="Invalid product URL"):
        _feed_url("https://merchant.example:invalid/item", "product", max_length=100)
    with pytest.raises(ValueError, match="Invalid image URL"):
        _feed_url("http://images.example/item.jpg", "image", max_length=100, https_only=True)
    with pytest.raises(ValueError, match="Invalid product URL"):
        _feed_url("https://merchant.example/item path", "product", max_length=100)


def test_parser_accepts_records_without_optional_sku():
    fields = _record().split("|")
    fields[2] = ""
    source = "HDR|12345|Merchant|now\n" + "|".join(fields) + "\nTRL|1\n"

    catalog = parse_product_catalog(source)

    assert len(catalog.products) == 1
    assert catalog.products[0].sku == ""
