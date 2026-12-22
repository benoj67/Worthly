import os
import sys
from pathlib import Path

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import crud
import models
from database import Base


def test_product_search_matches_name_brand_category_and_model_number():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()

    try:
        products = [
            models.Product(
                name="GeForce RTX 5070",
                brand="NVIDIA",
                category="Graphics Cards",
                model_number="RTX5070-12G",
            ),
            models.Product(
                name="Gaming Laptop",
                brand="ASUS",
                category="Computers",
                model_number="ROG-ZX900",
            ),
            models.Product(
                name="Studio Monitor",
                brand="ViewSonic",
                category="Displays",
                model_number="VX2780",
            ),
        ]
        session.add_all(products)
        session.commit()

        assert [item.name for item in crud.get_products(session, "5070")] == [
            "GeForce RTX 5070"
        ]
        assert [item.name for item in crud.get_products(session, "nvidia")] == [
            "GeForce RTX 5070"
        ]
        assert [item.name for item in crud.get_products(session, "Displays")] == [
            "Studio Monitor"
        ]
        assert [item.name for item in crud.get_products(session, "ROG-ZX900")] == [
            "Gaming Laptop"
        ]
        assert crud.get_products(session, "no matching product") == []
    finally:
        session.close()
        engine.dispose()



def test_product_search_paginates_with_stable_order():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()

    try:
        session.add_all([
            models.Product(
                name=f"Product {index}",
                category="Test",
            )
            for index in range(1, 8)
        ])
        session.commit()

        first_page = crud.get_products(session, limit=3, offset=0)
        second_page = crud.get_products(session, limit=3, offset=3)
        final_page = crud.get_products(session, limit=3, offset=6)

        assert [item.name for item in first_page] == [
            "Product 1", "Product 2", "Product 3"
        ]
        assert [item.name for item in second_page] == [
            "Product 4", "Product 5", "Product 6"
        ]
        assert [item.name for item in final_page] == ["Product 7"]
    finally:
        session.close()
        engine.dispose()



def test_product_filters_categories_and_server_sorting():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)()

    try:
        session.add_all([
            models.Product(name="Zen Phone", brand="Zen", category="Phones"),
            models.Product(name="Alpha Laptop", brand="Alpha", category="Computers"),
            models.Product(name="Beta Phone", brand="Beta", category="Phones"),
        ])
        session.commit()

        assert [item.name for item in crud.get_products(
            session, category="Phones"
        )] == ["Beta Phone", "Zen Phone"]
        assert [item.name for item in crud.get_products(
            session, sort_by="newest"
        )] == ["Beta Phone", "Alpha Laptop", "Zen Phone"]
        assert crud.get_product_categories(session) == ["Computers", "Phones"]
    finally:
        session.close()
        engine.dispose()
