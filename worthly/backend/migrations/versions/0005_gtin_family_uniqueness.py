"""Enforce cross-type uniqueness for GTIN, UPC, and EAN values.

Revision ID: 0005_gtin_family_uniqueness
Revises: 0004_price_history_indexes
"""

import sqlalchemy as sa

from alembic import op

revision = "0005_gtin_family_uniqueness"
down_revision = "0004_price_history_indexes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Fail explicitly rather than silently choosing a product if legacy data
    # already assigns one GTIN-family value to multiple identifier rows.
    connection = op.get_bind()
    duplicate = connection.execute(
        sa.text(
            """
            SELECT normalized_value
            FROM product_identifiers
            WHERE identifier_type IN ('GTIN', 'UPC', 'EAN')
            GROUP BY normalized_value
            HAVING COUNT(*) > 1
            LIMIT 1
            """
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise RuntimeError(
            "Cannot enforce GTIN/UPC/EAN uniqueness: normalized identifier "
            f"{duplicate!r} already has multiple records. Resolve the conflicting "
            "product identifiers before retrying this migration."
        )

    # Concurrent index creation keeps the live catalogue writable.
    with op.get_context().autocommit_block():
        # A failed concurrent index build can leave an invalid index behind.
        # Since this revision is not marked applied until the migration completes,
        # remove any leftover index before retrying the build.
        op.execute(
            "DROP INDEX CONCURRENTLY IF EXISTS uq_product_identifiers_gtin_family"
        )
        op.execute(
            """
            CREATE UNIQUE INDEX CONCURRENTLY
            uq_product_identifiers_gtin_family
            ON product_identifiers (normalized_value)
            WHERE identifier_type IN ('GTIN', 'UPC', 'EAN')
            """
        )


def downgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute(
            "DROP INDEX CONCURRENTLY IF EXISTS uq_product_identifiers_gtin_family"
        )
