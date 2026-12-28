"""Baseline Worthly schema and add product identifiers.

This baseline is intentionally idempotent: the original three tables were
created by SQLAlchemy create_all before Alembic was introduced. It therefore
creates those tables only when absent, then adds the identifier table.
"""

from alembic import op

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS products (
            id SERIAL PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            brand VARCHAR(100),
            category VARCHAR(100) NOT NULL,
            description TEXT,
            model_number VARCHAR(100),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE IF NOT EXISTS retailers (
            id SERIAL PRIMARY KEY,
            name VARCHAR(150) NOT NULL UNIQUE,
            website VARCHAR(500),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE IF NOT EXISTS product_prices (
            id SERIAL PRIMARY KEY,
            product_id INTEGER NOT NULL REFERENCES products(id),
            retailer_id INTEGER NOT NULL REFERENCES retailers(id),
            price NUMERIC(10, 2) NOT NULL,
            currency VARCHAR(3) NOT NULL DEFAULT 'CAD',
            product_url VARCHAR(1000),
            in_stock BOOLEAN NOT NULL DEFAULT TRUE,
            recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE IF NOT EXISTS product_identifiers (
            id SERIAL PRIMARY KEY,
            product_id INTEGER NOT NULL
                REFERENCES products(id) ON DELETE CASCADE,
            identifier_type VARCHAR(20) NOT NULL
                CHECK (identifier_type IN ('GTIN', 'UPC', 'EAN', 'MPN', 'ASIN', 'ISBN')),
            identifier_value VARCHAR(128) NOT NULL,
            normalized_value VARCHAR(128) NOT NULL,
            source VARCHAR(100),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)

    op.execute("CREATE INDEX IF NOT EXISTS ix_products_id ON products (id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_products_name ON products (name)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_products_category ON products (category)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_retailers_id ON retailers (id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_product_prices_id ON product_prices (id)")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_product_prices_product_id ON product_prices (product_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_product_prices_retailer_id ON product_prices (retailer_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_product_prices_recorded_at ON product_prices (recorded_at)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_product_identifiers_product_id ON product_identifiers (product_id)"
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_product_identifiers_id ON product_identifiers (id)")
    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS uq_product_identifiers_global
        ON product_identifiers (identifier_type, normalized_value)
        WHERE identifier_type IN ('GTIN', 'UPC', 'EAN', 'ASIN', 'ISBN')
    """)
    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS uq_product_identifiers_per_product
        ON product_identifiers (product_id, identifier_type, normalized_value)
    """)


def downgrade() -> None:
    # Keep the original products, retailers, and product_prices tables intact.
    op.execute("DROP TABLE IF EXISTS product_identifiers")
