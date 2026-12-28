from hypothesis import given, strategies as st

from identifier_utils import has_valid_gtin_check_digit, normalize_identifier


def _append_gtin_check_digit(payload: str) -> str:
    weighted_sum = sum(
        int(digit) * (3 if position % 2 == 0 else 1)
        for position, digit in enumerate(reversed(payload))
    )
    return f"{payload}{(-weighted_sum) % 10}"


@given(st.text(alphabet=st.characters(blacklist_categories=("Cs",)), max_size=80))
def test_identifier_normalization_is_idempotent(value: str) -> None:
    normalized = normalize_identifier(value)

    assert normalize_identifier(normalized) == normalized
    assert not any(character.isspace() or character == "-" for character in normalized)


@given(st.text(alphabet="0123456789", min_size=7, max_size=7))
def test_valid_ean8_check_digits_are_accepted(payload: str) -> None:
    identifier = _append_gtin_check_digit(payload)

    assert len(identifier) == 8
    assert has_valid_gtin_check_digit(identifier)


@given(st.text(alphabet="0123456789", min_size=11, max_size=11))
def test_valid_upc_check_digits_are_accepted(payload: str) -> None:
    identifier = _append_gtin_check_digit(payload)

    assert len(identifier) == 12
    assert has_valid_gtin_check_digit(identifier)


@given(st.text(alphabet="0123456789", min_size=12, max_size=12))
def test_valid_ean13_check_digits_are_accepted(payload: str) -> None:
    identifier = _append_gtin_check_digit(payload)

    assert len(identifier) == 13
    assert has_valid_gtin_check_digit(identifier)


@given(st.text(alphabet="0123456789", min_size=13, max_size=13))
def test_valid_gtin14_check_digits_are_accepted(payload: str) -> None:
    identifier = _append_gtin_check_digit(payload)

    assert len(identifier) == 14
    assert has_valid_gtin_check_digit(identifier)


@given(st.text(alphabet="0123456789", min_size=7, max_size=7))
def test_invalid_ean8_check_digits_are_rejected(payload: str) -> None:
    identifier = _append_gtin_check_digit(payload)
    incorrect_check_digit = str((int(identifier[-1]) + 1) % 10)

    assert not has_valid_gtin_check_digit(identifier[:-1] + incorrect_check_digit)
