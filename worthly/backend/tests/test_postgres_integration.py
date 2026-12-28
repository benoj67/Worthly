import os
import sys
from decimal import Decimal
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from testcontainers.community.postgres import PostgresContainer

import models
from database import Base


@pytest.mark.integration
def test_postgres_schema_persists_comparison_data_and_enforces_identifier_uniqueness():
    with PostgresContainer("postgres:16-alpine", driver=None) as postgres:
        connection_url = postgres.get_connection_url(driver=None)
        sqlalchemy_url = connection_url.replace(
            "postgresql://",
            "postgresql+psycopg://",
            1,
        )
        engine = create_engine(sqlalchemy_url)

        try:
            Base.metadata.create_all(bind=engine)

            price_indexes = {
                index["name"] for index in inspect(engine).get_indexes("product_prices")
            }
            assert {
                "ix_product_prices_offer_recorded_id",
                "ix_product_prices_product_retailer_recorded_id",
                "ix_product_prices_product_currency_recorded_id",
            }.issubset(price_indexes)
            identifier_indexes = {
                index["name"]
                for index in inspect(engine).get_indexes("product_identifiers")
            }
            assert "uq_product_identifiers_gtin_family" in identifier_indexes

            with Session(engine) as session:
                product = models.Product(
                    name="Worthly PostgreSQL Integration Product",
                    brand="Worthly Test",
                    category="Computers",
                )
                duplicate_candidate = models.Product(
                    name="Second Worthly PostgreSQL Integration Product",
                    brand="Worthly Test",
                    category="Computers",
                )
                retailer = models.Retailer(
                    name="Worthly PostgreSQL Integration Retailer",
                    website="https://example.com",
                )
                session.add_all([product, duplicate_candidate, retailer])
                session.flush()

                session.add(
                    models.ProductPrice(
                        product_id=product.id,
                        retailer_id=retailer.id,
                        price=Decimal("899.99"),
                        currency="CAD",
                        product_url="https://example.com/product",
                        in_stock=True,
                    )
                )
                session.add(
                    models.ProductIdentifier(
                        product_id=product.id,
                        identifier_type="GTIN",
                        identifier_value="00012345600012",
                        normalized_value="00012345600012",
                        source="integration-test",
                    )
                )
                session.commit()

                saved_price = session.scalar(
                    select(models.ProductPrice).where(models.ProductPrice.product_id == product.id)
                )
                saved_identifier = session.scalar(
                    select(models.ProductIdentifier).where(
                        models.ProductIdentifier.product_id == product.id
                    )
                )

                assert saved_price is not None
                assert saved_price.price == Decimal("899.99")
                assert saved_price.currency == "CAD"
                assert saved_identifier is not None
                assert saved_identifier.normalized_value == "00012345600012"

                session.add(
                    models.ProductIdentifier(
                        product_id=duplicate_candidate.id,
                        identifier_type="GTIN",
                        identifier_value="00012345600012",
                        normalized_value="00012345600012",
                        source="duplicate-integration-test",
                    )
                )
                with pytest.raises(IntegrityError):
                    session.commit()
                session.rollback()

                # The same value must also be rejected when the identifier
                # family label changes from GTIN to UPC.
                session.add(
                    models.ProductIdentifier(
                        product_id=duplicate_candidate.id,
                        identifier_type="UPC",
                        identifier_value="00012345600012",
                        normalized_value="00012345600012",
                        source="cross-type-duplicate-integration-test",
                    )
                )
                with pytest.raises(IntegrityError):
                    session.commit()
                session.rollback()
        finally:
            engine.dispose()


@pytest.mark.integration
def test_alembic_migrations_upgrade_and_downgrade_on_postgres():
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import text

    with PostgresContainer("postgres:16-alpine", driver=None) as postgres:
        connection_url = postgres.get_connection_url(driver=None).replace(
            "postgresql://", "postgresql+psycopg://", 1
        )
        config_path = Path(__file__).resolve().parents[1] / "alembic.ini"
        config = Config(str(config_path))
        config.set_main_option("sqlalchemy.url", connection_url.replace("%", "%%"))
        previous_migration_url = os.environ.get("DATABASE_URL_MIGRATIONS")
        os.environ["DATABASE_URL_MIGRATIONS"] = connection_url
        engine = create_engine(connection_url)
        try:
            command.upgrade(config, "head")
            inspector = inspect(engine)
            assert "products" in inspector.get_table_names()
            assert "product_prices" in inspector.get_table_names()
            with engine.connect() as connection:
                revision = connection.scalar(text("SELECT version_num FROM alembic_version"))
            assert revision == "0005_gtin_family_uniqueness"

            command.downgrade(config, "base")
            downgraded_tables = set(inspect(engine).get_table_names())
            assert {"products", "retailers", "product_prices"}.issubset(downgraded_tables)
            assert "product_identifiers" not in downgraded_tables
            command.upgrade(config, "head")
            upgraded_tables = set(inspect(engine).get_table_names())
            assert "products" in upgraded_tables
            assert "product_identifiers" in upgraded_tables
        finally:
            engine.dispose()
            if previous_migration_url is None:
                os.environ.pop("DATABASE_URL_MIGRATIONS", None)
            else:
                os.environ["DATABASE_URL_MIGRATIONS"] = previous_migration_url
