
from pydantic import BaseModel, ConfigDict, Field

from datetime import datetime
from decimal import Decimal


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

    model_config = ConfigDict(from_attributes=True)

class RetailerCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    website: str | None = Field(default=None, max_length=500)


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
    product_url: str | None = None
    in_stock: bool = True


class ProductPriceResponse(BaseModel):
    id: int
    product_id: int
    retailer_id: int
    price: Decimal
    currency: str
    product_url: str | None
    in_stock: bool
    recorded_at: datetime

    model_config = ConfigDict(from_attributes=True)

class PriceComparisonResponse(BaseModel):
    product_id: int
    retailer_id: int
    retailer_name: str
    price: Decimal
    currency: str
    product_url: str | None
    recorded_at: datetime
