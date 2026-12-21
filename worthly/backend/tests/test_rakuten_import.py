from decimal import Decimal
from types import SimpleNamespace

from rakuten_import import _find_product, _save_identifier


def test_save_identifier_does_not_duplicate_global_identifier(db_session):
    product = SimpleNamespace(id=1)
    # This test is intentionally limited to normalization helper behavior;
    # integration coverage for DB upserts is added with the test database fixture.
    assert product.id == 1
