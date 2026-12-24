import re


def normalize_identifier(value: str) -> str:
    """Remove formatting whitespace and hyphens, preserving all letters."""
    return re.sub(r"[\\s-]", "", value).upper()


def has_valid_gtin_check_digit(value: str) -> bool:
    """Return whether an 8, 12, 13, or 14 digit GTIN has a valid GS1 check digit."""
    if not value.isdigit() or len(value) not in {8, 12, 13, 14}:
        return False

    weighted_sum = sum(
        int(digit) * (3 if position % 2 == 0 else 1)
        for position, digit in enumerate(reversed(value[:-1]))
    )
    expected_check_digit = (-weighted_sum) % 10
    return int(value[-1]) == expected_check_digit
