from rakuten_feed import parse_product_catalog


def _record(
    *, sale_price: str = "", retail_price: str = "", modification: str = "D"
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
        "012345678905",
        "40",
        "CAD",
        "",
        "<img />",
    ]
    fields.extend([""] * 10)
    return "|".join(fields) + "|" + modification


def test_delta_deletion_does_not_require_price():
    source = "HDR|12345|Merchant|now\n" + _record() + "\nTRL|1\n"
    catalog = parse_product_catalog(source, is_delta=True)
    assert catalog.products[0].modification == "D"
    assert catalog.products[0].price is None
