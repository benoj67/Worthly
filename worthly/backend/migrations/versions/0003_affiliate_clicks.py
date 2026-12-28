"""Record privacy-conscious outbound affiliate clicks.

Revision ID: 0003_affiliate_clicks
Revises: 0002_retailer_offers
"""

from alembic import op

revision = "0003_affiliate_clicks"
down_revision = "0002_retailer_offers"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS affiliate_clicks (
            id SERIAL PRIMARY KEY,
            product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
            retailer VARCHAR(100) NOT NULL,
            placement VARCHAR(50) NOT NULL,
            campaign VARCHAR(100),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_affiliate_clicks_product_id ON affiliate_clicks (product_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_affiliate_clicks_created_at ON affiliate_clicks (created_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS affiliate_clicks")
