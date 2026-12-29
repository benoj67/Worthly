"""Parser for Rakuten Advertising pipe-delimited Product Catalog feeds.

The downloader/import job is deliberately separate: this module validates and
normalizes feed records without making network or database changes.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from io import StringIO
from typing import TextIO
from urllib.parse import urlsplit


@dataclass(frozen=True)
class RakutenProduct:
    product_id: str | None
    name: str
    sku: str
    category: str
    product_url: str
    image_url: str
    buy_url: str | None
    description: str | None
    price: Decimal | None
    retail_price: Decimal | None
    brand: str | None
    manufacturer_part_number: str | None
    availability: str | None
    upc: str | None
    currency: str
    attributes: tuple[str, ...]
    modification: str | None = None


@dataclass(frozen=True)
class ParsedCatalog:
    merchant_id: str
    merchant_name: str
    generated_at: str
    products: tuple[RakutenProduct, ...]
    declared_product_count: int
    is_delta: bool


def _optional(value: str) -> str | None:
    value = value.strip()
    return value or None


def _feed_url(value: str, field_name: str, *, max_length: int, https_only: bool = False) -> str:
    """Validate an externally supplied absolute URL without restricting affiliate hosts."""
    value = value.strip()
    if not value:
        return ""
    if len(value) > max_length or any(
        character.isspace() or ord(character) < 32 for character in value
    ):
        raise ValueError(f"Invalid {field_name} URL in Rakuten feed")
    try:
        parsed = urlsplit(value)
        hostname = parsed.hostname
        # Accessing .port also validates malformed port syntax.
        parsed.port  # noqa: B018
    except ValueError as exc:
        raise ValueError(f"Invalid {field_name} URL in Rakuten feed") from exc
    allowed_schemes = {"https"} if https_only else {"http", "https"}
    if (
        parsed.scheme.lower() not in allowed_schemes
        or not hostname
        or parsed.username is not None
        or parsed.password is not None
        or chr(92) in value
    ):
        raise ValueError(f"Invalid {field_name} URL in Rakuten feed")
    return value


def _price(value: str, field_name: str) -> Decimal | None:
    value = value.strip()
    if not value:
        return None
    # Rakuten lets publishers choose comma or period decimal separators.
    normalized = value.replace(",", ".")
    try:
        result = Decimal(normalized)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid {field_name} value in Rakuten feed") from exc
    try:
        has_subcent_precision = result != result.quantize(Decimal("0.01"))
    except InvalidOperation as exc:
        raise ValueError(f"Invalid {field_name} value in Rakuten feed") from exc
    if (
        not result.is_finite()
        or result < 0
        or result >= Decimal("100000000")
        or has_subcent_precision
    ):
        raise ValueError(f"Invalid {field_name} value in Rakuten feed")
    return result


def parse_product_catalog(
    source: str | TextIO,
    *,
    is_delta: bool = False,
) -> ParsedCatalog:
    """Parse a decompressed Rakuten TXT feed and validate its trailer count."""
    stream = StringIO(source) if isinstance(source, str) else source
    rows = csv.reader(stream, delimiter="|", quotechar='"', strict=True)

    header: list[str] | None = None
    trailer_count: int | None = None
    products: list[RakutenProduct] = []
    seen_product_ids: set[str] = set()
    seen_skus: set[str] = set()
    trailer_seen = False

    for row in rows:
        if not row or not any(cell.strip() for cell in row):
            continue
        record_type = row[0].strip()

        if record_type == "HDR":
            if header is not None:
                raise ValueError("Rakuten feed contains multiple headers")
            if products or trailer_count is not None:
                raise ValueError("Rakuten feed header must be the first record")
            if len(row) != 4 or not all(value.strip() for value in row[1:]):
                raise ValueError("Rakuten feed header is incomplete")
            header = row
            continue

        if record_type == "TRL":
            if header is None:
                raise ValueError("Rakuten feed trailer appeared before header")
            if trailer_count is not None or len(row) != 2:
                raise ValueError("Rakuten feed trailer is invalid")
            try:
                trailer_count = int(row[1])
            except ValueError as exc:
                raise ValueError("Rakuten feed trailer count is invalid") from exc
            if trailer_count < 0:
                raise ValueError("Rakuten feed trailer count is invalid")
            trailer_seen = True
            continue

        if header is None:
            raise ValueError("Rakuten product record appeared before header")
        if trailer_seen:
            raise ValueError("Rakuten product record appeared after trailer")
        if len(row) < 38:
            raise ValueError("Rakuten product record has fewer than 38 fields")

        fields = [value.strip() for value in row]
        modification = None
        if is_delta:
            if len(fields) not in (39, 51):
                raise ValueError("Rakuten delta record has an unexpected field count")
            modification = fields[-1].upper()
            if modification not in {"I", "U", "D"}:
                raise ValueError("Rakuten delta record has an invalid modification")
        elif len(fields) not in (38, 50):
            raise ValueError("Rakuten full-feed record has an unexpected field count")

        # A merchant ID or SKU must identify every listing; duplicates in one
        # file are ambiguous and must not silently overwrite earlier rows.
        product_id = _optional(fields[0])
        sku = _optional(fields[2])
        if not product_id and not sku:
            raise ValueError("Rakuten product record is missing its product ID and SKU")
        if product_id and product_id in seen_product_ids:
            raise ValueError("Rakuten feed contains a duplicate product ID")
        if sku and sku in seen_skus:
            raise ValueError("Rakuten feed contains a duplicate SKU")
        if product_id:
            seen_product_ids.add(product_id)
        if sku:
            seen_skus.add(sku)

        # Deletion records need identifiers, not price fields.
        retail = _price(fields[13], "retail price")
        sale = _price(fields[12], "sale price")
        if modification != "D" and retail is None:
            raise ValueError("Rakuten product record is missing retail price")
        price = sale if sale is not None and sale > 0 else retail
        currency = fields[25].upper()
        if len(currency) != 3 or not currency.isascii() or not currency.isalpha():
            raise ValueError("Rakuten product record has an invalid currency")
        if modification != "D" and not fields[1]:
            raise ValueError("Rakuten product record is missing its product name")

        products.append(
            RakutenProduct(
                product_id=product_id,
                name=fields[1],
                sku=sku or "",
                category=fields[3],
                product_url=_feed_url(fields[5], "product", max_length=1000),
                image_url=_feed_url(fields[6], "image", max_length=1000, https_only=True),
                buy_url=_feed_url(fields[7], "purchase", max_length=1500) or None,
                description=_optional(fields[8]) or _optional(fields[9]),
                price=price,
                retail_price=retail,
                brand=_optional(fields[16]),
                manufacturer_part_number=_optional(fields[19]),
                availability=_optional(fields[22]),
                upc=_optional(fields[23]),
                currency=currency,
                attributes=tuple(fields[28:-1] if is_delta else fields[28:]),
                modification=modification,
            )
        )

    if header is None:
        raise ValueError("Rakuten feed is missing its header")
    if trailer_count is None:
        raise ValueError("Rakuten feed is missing its trailer")
    if trailer_count != len(products):
        raise ValueError(
            f"Rakuten feed trailer declares {trailer_count} products but contains {len(products)}"
        )

    return ParsedCatalog(
        merchant_id=header[1].strip(),
        merchant_name=header[2].strip(),
        generated_at=header[3].strip(),
        products=tuple(products),
        declared_product_count=trailer_count,
        is_delta=is_delta,
    )
