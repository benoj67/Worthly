"""Add composite indexes for product price history access paths.

Revision ID: 0004_price_history_indexes
Revises: 0003_affiliate_clicks
"""
from alembic import op

revision = "0004_price_history_indexes"
down_revision = "0003_affiliate_clicks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Price history can grow continuously. Concurrent index builds avoid
    # blocking normal reads and writes while PostgreSQL builds each index.
    with op.get_context().autocommit_block():
        op.execute("""
            CREATE INDEX CONCURRENTLY IF NOT EXISTS
            ix_product_prices_offer_recorded_id
            ON product_prices (offer_id, recorded_at, id)
        """)
        op.execute("""
            CREATE INDEX CONCURRENTLY IF NOT EXISTS
            ix_product_prices_product_retailer_recorded_id
            ON product_prices (product_id, retailer_id, recorded_at, id)
        """)
        op.execute("""
            CREATE INDEX CONCURRENTLY IF NOT EXISTS
            ix_product_prices_product_currency_recorded_id
            ON product_prices (product_id, currency, recorded_at, id)
        """)


def downgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute(
            "DROP INDEX CONCURRENTLY IF EXISTS ix_product_prices_offer_recorded_id"
        )
        op.execute(
            "DROP INDEX CONCURRENTLY IF EXISTS ix_product_prices_product_retailer_recorded_id"
        )
        op.execute(
            "DROP INDEX CONCURRENTLY IF EXISTS ix_product_prices_product_currency_recorded_id"
        )
