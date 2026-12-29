import os
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

import crud
import models
from database import Base


@pytest.fixture
def db() -> Iterator[Session]:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session: Session = sessionmaker(bind=engine)()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def test_duplicate_candidates_normalize_brand_name_and_model_number(db: Session):
    db.add_all(
        [
            models.Product(
                name="  Example   Laptop ",
                brand=" ACME ",
                model_number=" Model-X ",
                category="Computers",
            ),
            models.Product(
                name="example laptop",
                brand="acme",
                model_number="model-x",
                category="Computers",
            ),
        ]
    )
    db.commit()

    result = crud.get_catalogue_duplicate_candidates(db)

    assert result["total_candidate_groups"] == 1
    assert result["automatic_merging"] is False
    candidate = result["candidate_groups"][0]
    assert candidate["match_type"] == "brand_name_model"
    assert candidate["confidence"] == "high"
    assert candidate["reason"] == "Same normalized brand, product name, and model number."
    assert [product["id"] for product in candidate["products"]] == [1, 2]


def test_duplicate_candidates_without_model_numbers_require_manual_review(db: Session):
    db.add_all(
        [
            models.Product(name="Example Monitor", brand="ACME", category="Displays"),
            models.Product(name=" example monitor ", brand=" acme ", category="Displays"),
            models.Product(name="Example Monitor", category="Displays"),
            models.Product(name="Unrelated Product", brand="Other", category="Displays"),
        ]
    )
    db.commit()

    result = crud.get_catalogue_duplicate_candidates(db)

    assert result["total_candidate_groups"] == 1
    candidate = result["candidate_groups"][0]
    assert candidate["match_type"] == "brand_name"
    assert candidate["confidence"] == "review"
    assert (
        candidate["reason"] == "Same normalized brand and product name; model numbers are missing."
    )
    assert len(candidate["products"]) == 2


def test_duplicate_candidates_keep_model_variants_separate_and_apply_limit(db: Session):
    db.add_all(
        [
            models.Product(
                name="Example Laptop",
                brand="ACME",
                category="Computers",
                model_number="A1",
            ),
            models.Product(
                name="Example Laptop",
                brand="ACME",
                category="Computers",
                model_number="A1",
            ),
            models.Product(
                name="Example Laptop",
                brand="ACME",
                category="Computers",
                model_number="B2",
            ),
            models.Product(
                name="Example Laptop",
                brand="ACME",
                category="Computers",
                model_number="B2",
            ),
            models.Product(
                name="Example Tablet",
                brand="ACME",
                category="Computers",
                model_number="T1",
            ),
            models.Product(
                name="Example Tablet",
                brand="ACME",
                category="Computers",
                model_number="T1",
            ),
        ]
    )
    db.commit()

    result: dict[str, Any] = crud.get_catalogue_duplicate_candidates(db, limit=1)

    assert result["total_candidate_groups"] == 3
    assert len(result["candidate_groups"]) == 1
    assert result["candidate_groups"][0]["products"][0]["model_number"] == "A1"
