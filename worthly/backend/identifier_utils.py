import re


def normalize_identifier(value: str) -> str:
    """Remove formatting whitespace and hyphens, preserving all letters."""
    return re.sub(r"[\s-]", "", value).upper()
