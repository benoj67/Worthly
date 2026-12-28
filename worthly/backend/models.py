from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    brand: Mapped[str | None] = mapped_column(String(100), nullable=True)
    category: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    model_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Retailer(Base):
    __tablename__ = "retailers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(150), unique=True, nullable=False)
    website: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class RetailerOffer(Base):
    """Stable retailer-specific catalogue listing, separate from price history."""

    __tablename__ = "retailer_offers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    product_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True
    )
    retailer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("retailers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    external_product_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    retailer_sku: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    product_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    buy_url: Mapped[str | None] = mapped_column(String(1500), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    shipping_information: Mapped[str | None] = mapped_column(Text, nullable=True)
    availability: Mapped[str | None] = mapped_column(String(50), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    source_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    __table_args__ = (
        UniqueConstraint(
            "retailer_id",
            "external_product_id",
            name="uq_retailer_offers_external_product",
        ),
    )


class ProductPrice(Base):
    __tablename__ = "product_prices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    product_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("products.id"), nullable=False, index=True
    )
    retailer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("retailers.id"), nullable=False, index=True
    )
    offer_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("retailer_offers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    price: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    retail_price: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), default="CAD", nullable=False)
    product_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    in_stock: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )

    __table_args__ = (
        Index("ix_product_prices_offer_recorded_id", "offer_id", "recorded_at", "id"),
        Index(
            "ix_product_prices_product_retailer_recorded_id",
            "product_id",
            "retailer_id",
            "recorded_at",
            "id",
        ),
        Index(
            "ix_product_prices_product_currency_recorded_id",
            "product_id",
            "currency",
            "recorded_at",
            "id",
        ),
    )


class AffiliateClick(Base):
    """Privacy-conscious outbound affiliate click event; stores no visitor identifiers."""

    __tablename__ = "affiliate_clicks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    product_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("products.id", ondelete="SET NULL"), nullable=True, index=True
    )
    retailer: Mapped[str] = mapped_column(String(100), nullable=False)
    placement: Mapped[str] = mapped_column(String(50), nullable=False)
    campaign: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )


class ProductIdentifier(Base):
    __tablename__ = "product_identifiers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    product_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True
    )
    identifier_type: Mapped[str] = mapped_column(String(20), nullable=False)
    identifier_value: Mapped[str] = mapped_column(String(128), nullable=False)
    normalized_value: Mapped[str] = mapped_column(String(128), nullable=False)
    source: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        Index(
            "uq_product_identifiers_global",
            "identifier_type",
            "normalized_value",
            unique=True,
            postgresql_where=text("identifier_type IN ('GTIN', 'UPC', 'EAN', 'ASIN', 'ISBN')"),
            sqlite_where=text("identifier_type IN ('GTIN', 'UPC', 'EAN', 'ASIN', 'ISBN')"),
        ),
        Index(
            "uq_product_identifiers_gtin_family",
            "normalized_value",
            unique=True,
            postgresql_where=text("identifier_type IN ('GTIN', 'UPC', 'EAN')"),
            sqlite_where=text("identifier_type IN ('GTIN', 'UPC', 'EAN')"),
        ),
        Index(
            "uq_product_identifiers_per_product",
            "product_id",
            "identifier_type",
            "normalized_value",
            unique=True,
        ),
    )
