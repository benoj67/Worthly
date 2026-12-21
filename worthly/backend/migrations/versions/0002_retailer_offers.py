"""Add canonical product images and stable retailer offer records.

Revision ID: 0002_retailer_offers
Revises: 0001_initial_schema
"""
from alembic import op

revision = "0002_retailer_offers"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url VARCHAR(1000)"
    )
    op.execute(
        "ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS retail_price NUMERIC(10, 2)"
    )

    op.execute("""
        CREATE TABLE IF NOT EXISTS retailer_offers (
            id SERIAL PRIMARY KEY,
            product_id INTEGER NOT NULL
                REFERENCES products(id) ON DELETE CASCADE,
            retailer_id INTEGER NOT NULL
                REFERENCES retailers(id) ON DELETE CASCADE,
            external_product_id VARCHAR(255),
            retailer_sku VARCHAR(255),
            product_url VARCHAR(1000),
            buy_url VARCHAR(1500),
            image_url VARCHAR(1000),
            shipping_information TEXT,
            availability VARCHAR(50),
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            source_updated_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_retailer_offers_external_product
                UNIQUE (retailer_id, external_product_id)
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_retailer_offers_product_id "
        "ON retailer_offers (product_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_retailer_offers_retailer_id "
        "ON retailer_offers (retailer_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_retailer_offers_retailer_sku "
        "ON retailer_offers (retailer_sku)"
    )
    op.execute("""
        ALTER TABLE product_prices
        ADD COLUMN IF NOT EXISTS offer_id INTEGER
        REFERENCES retailer_offers(id) ON DELETE SET NULL
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_product_prices_offer_id "
        "ON product_prices (offer_id)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_product_prices_offer_id")
    op.execute("ALTER TABLE product_prices DROP COLUMN IF EXISTS offer_id")
    op.execute("DROP TABLE IF EXISTS retailer_offers")
    op.execute("ALTER TABLE product_prices DROP COLUMN IF EXISTS retail_price")
    op.execute("ALTER TABLE products DROP COLUMN IF EXISTS image_url")
