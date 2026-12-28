from sqlalchemy import (
    Column,
    Integer,
    String,
    Text,
    DateTime,
    ForeignKey,
    Numeric,
    Boolean,
    Index,
    UniqueConstraint,
    text,
)
from sqlalchemy.sql import func

from database import Base


class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False, index=True)
    brand = Column(String(100), nullable=True)
    category = Column(String(100), nullable=False, index=True)
    description = Column(Text, nullable=True)
    model_number = Column(String(100), nullable=True)
    image_url = Column(String(1000), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class Retailer(Base):
    __tablename__ = "retailers"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), unique=True, nullable=False)
    website = Column(String(500), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class RetailerOffer(Base):
    """Stable retailer-specific catalogue listing, separate from price history."""

    __tablename__ = "retailer_offers"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(
        Integer, ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    retailer_id = Column(
        Integer, ForeignKey("retailers.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    external_product_id = Column(String(255), nullable=True)
    retailer_sku = Column(String(255), nullable=True, index=True)
    product_url = Column(String(1000), nullable=True)
    buy_url = Column(String(1500), nullable=True)
    image_url = Column(String(1000), nullable=True)
    shipping_information = Column(Text, nullable=True)
    availability = Column(String(50), nullable=True)
    is_active = Column(Boolean, nullable=False, server_default=text("true"))
    source_updated_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False,
    )
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(),
        nullable=False,
    )

    __table_args__ = (
        UniqueConstraint(
            "retailer_id", "external_product_id",
            name="uq_retailer_offers_external_product",
        ),
    )


class ProductPrice(Base):
    __tablename__ = "product_prices"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(
        Integer, ForeignKey("products.id"), nullable=False, index=True,
    )
    retailer_id = Column(
        Integer, ForeignKey("retailers.id"), nullable=False, index=True,
    )
    offer_id = Column(
        Integer, ForeignKey("retailer_offers.id", ondelete="SET NULL"),
        nullable=True, index=True,
    )
    price = Column(Numeric(10, 2), nullable=False)
    retail_price = Column(Numeric(10, 2), nullable=True)
    currency = Column(String(3), default="CAD", nullable=False)
    product_url = Column(String(1000), nullable=True)
    in_stock = Column(Boolean, default=True, nullable=False)

    recorded_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )

    __table_args__ = (
        # Support latest-observation lookups for stable retailer offers.
        Index(
            "ix_product_prices_offer_recorded_id",
            "offer_id",
            "recorded_at",
            "id",
        ),
        # Support legacy/manual listings without a stable offer_id.
        Index(
            "ix_product_prices_product_retailer_recorded_id",
            "product_id",
            "retailer_id",
            "recorded_at",
            "id",
        ),
        # Support CAD-only historical analytics and current-price lookups.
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

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(
        Integer, ForeignKey("products.id", ondelete="SET NULL"),
        nullable=True, index=True,
    )
    retailer = Column(String(100), nullable=False)
    placement = Column(String(50), nullable=False)
    campaign = Column(String(100), nullable=True)
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(),
        nullable=False, index=True,
    )


class ProductIdentifier(Base):
    __tablename__ = "product_identifiers"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(
        Integer,
        ForeignKey("products.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    identifier_type = Column(String(20), nullable=False)
    identifier_value = Column(String(128), nullable=False)
    normalized_value = Column(String(128), nullable=False)
    source = Column(String(100), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    __table_args__ = (
        Index(
            "uq_product_identifiers_global",
            "identifier_type",
            "normalized_value",
            unique=True,
            postgresql_where=text(
                "identifier_type IN ('GTIN', 'UPC', 'EAN', 'ASIN', 'ISBN')"
            ),
            sqlite_where=text(
                "identifier_type IN ('GTIN', 'UPC', 'EAN', 'ASIN', 'ISBN')"
            ),
        ),
        Index(
            "uq_product_identifiers_per_product",
            "product_id",
            "identifier_type",
            "normalized_value",
            unique=True,
        ),
    )
