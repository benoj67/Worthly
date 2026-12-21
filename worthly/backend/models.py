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


class ProductPrice(Base):
    __tablename__ = "product_prices"

    id = Column(Integer, primary_key=True, index=True)

    product_id = Column(
        Integer,
        ForeignKey("products.id"),
        nullable=False,
        index=True,
    )

    retailer_id = Column(
        Integer,
        ForeignKey("retailers.id"),
        nullable=False,
        index=True,
    )

    price = Column(Numeric(10, 2), nullable=False)
    currency = Column(String(3), default="CAD", nullable=False)
    product_url = Column(String(1000), nullable=True)
    in_stock = Column(Boolean, default=True, nullable=False)

    recorded_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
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
        ),
        Index(
            "uq_product_identifiers_per_product",
            "product_id",
            "identifier_type",
            "normalized_value",
            unique=True,
        ),
    )
