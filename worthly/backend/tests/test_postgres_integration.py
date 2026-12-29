import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.community.postgres import PostgresContainer

import models
from database import Base
from rakuten_feed import ParsedCatalog, RakutenProduct
from rakuten_import import import_rakuten_catalog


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
                index["name"] for index in inspect(engine).get_indexes("product_identifiers")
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
                        identifier_type="EAN",
                        identifier_value="4006381333931",
                        normalized_value="4006381333931",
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
                assert saved_identifier.normalized_value == "4006381333931"

                session.add(
                    models.ProductIdentifier(
                        product_id=duplicate_candidate.id,
                        identifier_type="EAN",
                        identifier_value="4006381333931",
                        normalized_value="4006381333931",
                        source="duplicate-integration-test",
                    )
                )
                with pytest.raises(IntegrityError):
                    session.commit()
                session.rollback()

                # The same value must also be rejected when the identifier
                # family label changes from EAN to GTIN.
                session.add(
                    models.ProductIdentifier(
                        product_id=duplicate_candidate.id,
                        identifier_type="GTIN",
                        identifier_value="4006381333931",
                        normalized_value="4006381333931",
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


@pytest.mark.integration
def test_concurrent_rakuten_imports_for_same_retailer_are_serialized():
    with PostgresContainer("postgres:16-alpine", driver=None) as postgres:
        connection_url = postgres.get_connection_url(driver=None).replace(
            "postgresql://", "postgresql+psycopg://", 1
        )
        engine = create_engine(connection_url, pool_size=5)
        session_factory = sessionmaker(bind=engine)
        first_session: Session | None = None
        try:
            Base.metadata.create_all(bind=engine)
            with session_factory() as setup:
                retailer = models.Retailer(
                    name="Concurrent Rakuten Integration Retailer",
                    website="https://example.com",
                )
                setup.add(retailer)
                setup.commit()
                retailer_id = retailer.id

            item = RakutenProduct(
                product_id="concurrent-product-1",
                name="Concurrent Import Product",
                sku="CONCURRENT-SKU-1",
                category="Computers",
                product_url="https://example.com/product",
                image_url="https://example.com/image.jpg",
                buy_url="https://example.com/buy",
                description=None,
                price=Decimal("899.99"),
                retail_price=Decimal("999.99"),
                brand="Example Brand",
                manufacturer_part_number=None,
                availability="in-stock",
                upc="012345678905",
                currency="CAD",
                attributes=(),
            )
            catalog = ParsedCatalog(
                merchant_id="concurrent-merchant",
                merchant_name="Concurrent Merchant",
                generated_at="2026-12-28T00:00:00Z",
                products=(item,),
                declared_product_count=1,
                is_delta=False,
            )

            first_session = session_factory()
            first_session.query(models.Retailer).filter(
                models.Retailer.id == retailer_id
            ).with_for_update().one()
            started = [threading.Event(), threading.Event()]

            def import_in_second_session(index: int):
                with session_factory() as second_session:
                    started[index].set()
                    return import_rakuten_catalog(second_session, catalog, retailer_id)

            with ThreadPoolExecutor(max_workers=2) as executor:
                futures = [executor.submit(import_in_second_session, index) for index in range(2)]
                assert all(event.wait(timeout=5) for event in started)
                # Both imports must wait for the first transaction's retailer lock.
                time.sleep(0.2)
                were_blocked_by_retailer_lock = all(not future.done() for future in futures)
                # Always release the lock before asserting, so a regression fails cleanly.
                first_session.commit()
                results = [future.result(timeout=15) for future in futures]
                assert were_blocked_by_retailer_lock

            created_products = [result["created_products"] for result in results]
            created_offers = [result["created_offers"] for result in results]
            assert all(isinstance(count, int) for count in created_products)
            assert all(isinstance(count, int) for count in created_offers)
            assert sum(count for count in created_products if isinstance(count, int)) == 1
            assert sum(count for count in created_offers if isinstance(count, int)) == 1
            with session_factory() as verify:
                assert verify.query(models.Product).count() == 1
                assert verify.query(models.RetailerOffer).count() == 1
                assert verify.query(models.ProductPrice).count() == 1
        finally:
            if first_session is not None:
                first_session.close()
            engine.dispose()
