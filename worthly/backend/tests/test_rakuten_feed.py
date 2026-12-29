from decimal import Decimal

import pytest

from rakuten_feed import parse_product_catalog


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
def test_feed_rejects_unsafe_product_purchase_and_image_urls(
    field_index: int, value: str
):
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
