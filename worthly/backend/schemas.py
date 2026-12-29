from datetime import datetime
from decimal import Decimal
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator

from identifier_utils import has_valid_gtin_check_digit, normalize_identifier


def _validate_web_url(
    value: str | None,
    *,
    field_name: str,
    https_only: bool = False,
    allowed_hosts: set[str] | None = None,
) -> str | None:
    if value is None:
        return None
    value = value.strip()
    try:
        parsed = urlsplit(value)
        hostname = (parsed.hostname or "").lower()
        parsed.port  # noqa: B018
    except ValueError as exc:
        raise ValueError(f"{field_name} must be a valid absolute web URL.") from exc

    allowed_schemes = {"https"} if https_only else {"http", "https"}
    if (
        len(value) == 0
        or any(character.isspace() or ord(character) < 32 for character in value)
        or chr(92) in value
        or parsed.scheme.lower() not in allowed_schemes
        or not hostname
        or parsed.username is not None
        or parsed.password is not None
        or (allowed_hosts is not None and hostname not in allowed_hosts)
    ):
        raise ValueError(f"{field_name} must be a valid absolute web URL.")
    return value


class ProductCreate(BaseModel):
    name: str = Field(min_length=2, max_length=255)
    brand: str | None = Field(default=None, max_length=100)
    category: str = Field(min_length=2, max_length=100)
    description: str | None = None
    model_number: str | None = Field(default=None, max_length=100)


class ProductResponse(BaseModel):
    id: int
    name: str
    brand: str | None
    category: str
    description: str | None
    model_number: str | None
    image_url: str | None = None

    model_config = ConfigDict(from_attributes=True)


class RetailerCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    website: str | None = Field(default=None, max_length=500)

    @field_validator("website")
    @classmethod
    def validate_website(cls, value: str | None) -> str | None:
        return _validate_web_url(value, field_name="Retailer website")


class RetailerResponse(BaseModel):
    id: int
    name: str
    website: str | None

    model_config = ConfigDict(from_attributes=True)


class ProductPriceCreate(BaseModel):
    product_id: int
    retailer_id: int
    price: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    currency: str = "CAD"
    product_url: str | None = Field(default=None, max_length=1000)
    in_stock: bool = True

    @field_validator("product_url")
    @classmethod
    def validate_product_url(cls, value: str | None) -> str | None:
        return _validate_web_url(value, field_name="Product URL")

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        value = value.strip().upper()
        if len(value) != 3 or not value.isalpha():
            raise ValueError("Currency must be a three-letter alphabetic code.")
        return value


class EbayListingImport(BaseModel):
    item_id: str = Field(min_length=1, max_length=255)
    title: str = Field(min_length=2, max_length=255)
    price: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    currency: str = Field(min_length=3, max_length=3)
    buying_options: list[str] = Field(min_length=1, max_length=4)
    item_url: str = Field(min_length=10, max_length=1000)
    affiliate_url: str | None = Field(default=None, max_length=1500)
    image_url: str | None = Field(default=None, max_length=1000)
    condition: str | None = Field(default=None, max_length=100)
    seller: str | None = Field(default=None, max_length=150)
    shipping_cost: str | None = Field(default=None, max_length=50)
    gtin: str | None = Field(default=None, max_length=14)

    @field_validator("gtin")
    @classmethod
    def validate_gtin(cls, value: str | None) -> str | None:
        if value is None:
            return None
        compact = normalize_identifier(value)
        if not compact.isdigit() or len(compact) not in {8, 12, 13, 14}:
            raise ValueError("GTIN must be an 8, 12, 13, or 14 digit identifier.")
        if not has_valid_gtin_check_digit(compact):
            raise ValueError("GTIN has an invalid GS1 check digit.")
        return compact

    @field_validator("buying_options")
    @classmethod
    def require_fixed_price(cls, value: list[str]) -> list[str]:
        if "FIXED_PRICE" not in value:
            raise ValueError(
                "Only fixed-price eBay listings can be imported into price comparisons."
            )
        return value

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        value = value.strip().upper()
        if not value.isalpha():
            raise ValueError("Currency must be a three-letter code.")
        return value

    @field_validator("item_url", "affiliate_url")
    @classmethod
    def validate_ebay_url(cls, value: str | None) -> str | None:
        return _validate_web_url(
            value,
            field_name="eBay listing link",
            https_only=True,
            allowed_hosts={"ebay.ca", "www.ebay.ca", "ebay.com", "www.ebay.com"},
        )

    @field_validator("image_url")
    @classmethod
    def validate_image_url(cls, value: str | None) -> str | None:
        return _validate_web_url(value, field_name="Product image URL", https_only=True)


class ProductPriceResponse(BaseModel):
    id: int
    product_id: int
    retailer_id: int
    price: Decimal
    retail_price: Decimal | None = None
    offer_id: int | None = None
    currency: str
    product_url: str | None
    in_stock: bool
    recorded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PriceComparisonResponse(BaseModel):
    id: int
    product_id: int
    retailer_id: int
    retailer_name: str
    offer_id: int | None = None
    price: Decimal
    retail_price: Decimal | None = None
    currency: str
    product_url: str | None
    shipping_information: str | None = None
    availability: str | None = None
    in_stock: bool
    recorded_at: datetime


class AffiliateClickCreate(BaseModel):
    product_id: int | None = Field(default=None, ge=1)
    retailer: str = Field(min_length=2, max_length=100)
    placement: Literal["product_comparison", "ebay_search", "amazon_search"]
    campaign: str | None = Field(default=None, max_length=100)

    @field_validator("retailer", "campaign")
    @classmethod
    def trim_optional_text(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class ProductIdentifierCreate(BaseModel):
    identifier_type: Literal["GTIN", "UPC", "EAN", "MPN", "ASIN", "ISBN"]
    identifier_value: str = Field(min_length=1, max_length=128)
    source: str | None = Field(default=None, max_length=100)

    @field_validator("identifier_value")
    @classmethod
    def validate_identifier_value(cls, value: str, info: ValidationInfo) -> str:
        value = value.strip()
        identifier_type = info.data.get("identifier_type")
        compact = normalize_identifier(value)

        expected_lengths = {
            "GTIN": {8, 12, 13, 14},
            "UPC": {12},
            "EAN": {13},
        }
        if identifier_type in expected_lengths:
            if not compact.isdigit() or len(compact) not in expected_lengths[identifier_type]:
                raise ValueError(f"Invalid {identifier_type} identifier length or format.")
            if not has_valid_gtin_check_digit(compact):
                raise ValueError(f"Invalid {identifier_type} GS1 check digit.")

        if identifier_type == "ASIN" and (len(compact) != 10 or not compact.isalnum()):
            raise ValueError("ASIN identifiers must contain 10 letters or digits.")

        if identifier_type == "ISBN" and not (
            (len(compact) == 10 and (compact[:9].isdigit() and compact[-1] in "0123456789X"))
            or (len(compact) == 13 and compact.isdigit())
        ):
            raise ValueError("ISBN must be a valid 10- or 13-character identifier.")
        if identifier_type == "ISBN" and len(compact) == 10:
            # ISBN-10 uses a modulo-11 weighted checksum; X represents ten.
            checksum = sum((10 - index) * int(digit) for index, digit in enumerate(compact[:9]))
            checksum += 10 if compact[-1] == "X" else int(compact[-1])
            if checksum % 11 != 0:
                raise ValueError("ISBN-10 has an invalid checksum.")
        if (
            identifier_type == "ISBN"
            and len(compact) == 13
            and not has_valid_gtin_check_digit(compact)
        ):
            raise ValueError("ISBN-13 has an invalid GS1 check digit.")

        return value


class ProductIdentifierResponse(BaseModel):
    id: int
    product_id: int
    identifier_type: str
    identifier_value: str
    source: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
