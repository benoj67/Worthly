# pyright: reportPrivateUsage=false
import os
import sys
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Protocol, cast

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
backend_root = Path(__file__).resolve().parent
while not (backend_root / "identifier_utils.py").is_file() and backend_root != backend_root.parent:
    backend_root = backend_root.parent
sys.path.insert(0, str(backend_root))

import pytest  # noqa: E402
from httpx import Response  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402
from starlette.testclient import TestClient  # noqa: E402

import amazon_api  # noqa: E402
import ebay_api  # noqa: E402
import main  # noqa: E402
import models  # noqa: E402
import schemas  # noqa: E402
from database import Base  # noqa: E402


class ApiTestClient(Protocol):
    def get(self, url: str, **kwargs: Any) -> Response: ...

    def post(self, url: str, **kwargs: Any) -> Response: ...

    def options(self, url: str, **kwargs: Any) -> Response: ...


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def override_get_db() -> Iterator[Session]:
        session: Session = TestingSession()
        try:
            yield session
        finally:
            session.close()

    main.app.dependency_overrides[main.get_db] = override_get_db
    with TestClient(main.app) as test_client:
        yield test_client
    main.app.dependency_overrides.clear()
    engine.dispose()


@pytest.fixture
def comparison_records(client: ApiTestClient) -> int:
    from main import get_db

    session: Session = next(main.app.dependency_overrides[get_db]())
    product = models.Product(name="Example Laptop", brand="Example", category="Computers")
    cad_store = models.Retailer(name="Canadian Store")
    usd_store = models.Retailer(name="US Store")
    session.add_all([product, cad_store, usd_store])
    session.flush()
    session.add_all(
        [
            models.ProductPrice(
                product_id=product.id,
                retailer_id=cad_store.id,
                price=Decimal("899.99"),
                currency="CAD",
                product_url="https://canada.example/laptop",
                in_stock=True,
            ),
            models.ProductPrice(
                product_id=product.id,
                retailer_id=usd_store.id,
                price=Decimal("599.99"),
                currency="USD",
                product_url="https://us.example/laptop",
                in_stock=True,
            ),
        ]
    )
    session.commit()
    product_id = product.id
    session.close()
    return product_id


def test_health_endpoint_has_stable_contract(client: ApiTestClient):
    response: Response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "healthy"}


def test_product_search_contract_supports_filters_and_pagination(client: ApiTestClient):
    response: Response = client.get(
        "/api/products",
        params={"search": "laptop", "category": "Computers", "limit": 10, "offset": 0},
    )

    assert response.status_code == 200
    assert isinstance(response.json(), list)


@pytest.mark.parametrize(
    ("params", "expected_status"),
    [
        ({"limit": 0}, 422),
        ({"limit": 101}, 422),
        ({"offset": -1}, 422),
        ({"sort_by": "lowest-price"}, 422),
    ],
)
def test_product_search_rejects_invalid_query_parameters(
    client: ApiTestClient, params: dict[str, str | int], expected_status: int
):
    response: Response = client.get("/api/products", params=params)

    assert response.status_code == expected_status


def test_price_comparison_contract_preserves_currency_and_retailer_details(
    client: ApiTestClient, comparison_records: int
):
    response: Response = client.get(f"/api/products/{comparison_records}/compare")

    assert response.status_code == 200
    offers: list[dict[str, Any]] = response.json()
    assert len(offers) == 2
    assert {offer["currency"] for offer in offers} == {"CAD", "USD"}
    assert {offer["retailer_name"] for offer in offers} == {
        "Canadian Store",
        "US Store",
    }
    assert all(offer["product_url"].startswith("https://") for offer in offers)


def test_comparison_returns_not_found_for_unknown_product(client: ApiTestClient):
    response: Response = client.get("/api/products/99999/compare")

    assert response.status_code == 404
    assert response.json()["detail"] == "Product not found"


@pytest.mark.parametrize(
    "path",
    [
        "/api/admin/verify",
        "/api/admin/affiliate-clicks/summary",
        "/api/admin/catalogue-duplicate-candidates",
        "/api/admin/catalogue-health",
        "/api/admin/ebay/status",
        "/api/admin/ebay/search?q=television",
        "/api/admin/amazon/status",
    ],
)
def test_admin_routes_reject_missing_credentials(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch, path: str
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "test-admin-token")

    response: Response = client.get(path)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize(
    ("path", "payload", "raw_body"),
    [
        ("/api/products", {"name": "Example Product", "category": "Electronics"}, None),
        (
            "/api/products/1/identifiers",
            {"identifier_type": "GTIN", "identifier_value": "4006381333931"},
            None,
        ),
        ("/api/retailers", {"name": "Example Retailer"}, None),
        (
            "/api/prices",
            {"product_id": 1, "retailer_id": 1, "price": "19.99", "currency": "CAD"},
            None,
        ),
        (
            "/api/admin/ebay/import",
            {
                "item_id": "v1|12345|0",
                "title": "Example Laptop",
                "price": "899.99",
                "currency": "CAD",
                "buying_options": ["FIXED_PRICE"],
                "item_url": "https://www.ebay.ca/itm/12345",
            },
            None,
        ),
        (
            "/api/admin/imports/rakuten/preview?retailer_id=1&expected_merchant_id=12345",
            None,
            b"feed",
        ),
        (
            "/api/admin/imports/rakuten?retailer_id=1&expected_merchant_id=12345",
            None,
            b"feed",
        ),
    ],
)
def test_admin_write_routes_reject_missing_credentials(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    payload: dict[str, Any] | None,
    raw_body: bytes | None,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "test-admin-token")

    if raw_body is None:
        response: Response = client.post(path, json=payload)
    else:
        response: Response = client.post(path, content=raw_body)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_amazon_upstream_failure_is_returned_as_safe_api_error(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    def fail_search(*args: Any, **kwargs: Any) -> None:
        raise amazon_api.AmazonApiError("Amazon catalogue access is unavailable.", 503)

    monkeypatch.setattr(amazon_api, "search_public_items", fail_search)
    response: Response = client.get("/api/amazon/search", params={"q": "laptop"})

    assert response.status_code == 503
    assert response.json() == {"detail": "Amazon catalogue access is unavailable."}


def test_affiliate_click_endpoint_rate_limits_repeated_client_events(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(main, "AFFILIATE_CLICK_MAX_REQUESTS", 1)
    monkeypatch.setattr(main, "AFFILIATE_CLICK_WINDOW_SECONDS", 60)

    payload = {
        "retailer": "Amazon.ca",
        "placement": "amazon_search",
    }
    first: Response = client.post("/api/affiliate-clicks", json=payload)
    second: Response = client.post("/api/affiliate-clicks", json=payload)

    assert first.status_code == 202
    assert first.json() == {"accepted": True}
    assert second.status_code == 429
    assert second.headers["retry-after"] == "60"
    assert second.json()["detail"] == "Too many click events. Please try again shortly."


def test_affiliate_click_rate_limit_state_is_bounded_and_expires(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(main, "AFFILIATE_CLICK_MAX_CLIENTS", 2)
    monkeypatch.setattr(main, "AFFILIATE_CLICK_WINDOW_SECONDS", 60)
    main._affiliate_click_requests.clear()
    monkeypatch.setattr(main, "_last_affiliate_click_cleanup", 0.0)

    assert main._consume_affiliate_click_quota("client-1", now=100.0)
    assert main._consume_affiliate_click_quota("client-2", now=100.0)
    assert main._consume_affiliate_click_quota("client-3", now=100.0)
    assert len(main._affiliate_click_requests) == 2
    assert "client-1" not in main._affiliate_click_requests

    assert main._consume_affiliate_click_quota("client-4", now=161.0)
    assert set(main._affiliate_click_requests) == {"client-4"}


def test_price_analytics_do_not_report_latest_out_of_stock_price_as_current(
    client: ApiTestClient, comparison_records: int
):
    from main import get_db

    session: Session = next(main.app.dependency_overrides[get_db]())
    product_id = comparison_records
    cad_retailer = session.query(models.Retailer).filter_by(name="Canadian Store").one()
    session.add(
        models.ProductPrice(
            product_id=product_id,
            retailer_id=cad_retailer.id,
            price=Decimal("799.99"),
            currency="CAD",
            product_url="https://canada.example/laptop",
            in_stock=False,
            recorded_at=datetime.now(UTC) + timedelta(days=1),
        )
    )
    session.commit()
    session.close()

    analytics: Response = client.get(f"/api/products/{product_id}/analytics")
    deal_score: Response = client.get(f"/api/products/{product_id}/deal-score")

    assert analytics.status_code == 200
    assert analytics.json()["current_price"] is None
    # Historical statistics remain available, including the out-of-stock
    # observation, while the actionable current price is unavailable.
    assert analytics.json()["price_count"] == 2
    assert analytics.json()["average_price"] == 849.99
    assert analytics.json()["lowest_price"] == "799.99"
    assert deal_score.status_code == 200
    assert deal_score.json() is None


@pytest.mark.parametrize(
    ("currency", "expected"),
    [("cad", "CAD"), (" USD ", "USD"), ("eur", "EUR")],
)
def test_product_price_create_normalizes_currency_codes(currency: str, expected: str):
    price = schemas.ProductPriceCreate(
        product_id=1,
        retailer_id=1,
        price=Decimal("19.99"),
        currency=currency,
    )

    assert price.currency == expected


@pytest.mark.parametrize("currency", ["US", "USDD", "12A", "???", ""])
def test_product_price_create_rejects_malformed_currency_codes(currency: str):
    with pytest.raises(ValueError, match="three-letter alphabetic code"):
        schemas.ProductPriceCreate(
            product_id=1,
            retailer_id=1,
            price=Decimal("19.99"),
            currency=currency,
        )


def test_cors_origins_are_normalized_and_deduplicated():
    assert main._parse_cors_origins(" https://EXAMPLE.com/,https://example.com ") == [
        "https://example.com"
    ]


def test_cors_origins_omit_scheme_default_ports():
    assert main._parse_cors_origins(
        "https://EXAMPLE.com:443,http://localhost:80,https://[::1]:8443"
    ) == ["https://example.com", "http://localhost", "https://[::1]:8443"]


@pytest.mark.parametrize(
    "configured",
    [
        "*",
        "null",
        "ftp://example.com",
        "https://example.com/path",
        "https://user:password@example.com",
        "https://example.com?query=1",
        "https://example.com:invalid",
        ",",
    ],
)
def test_cors_origins_reject_invalid_values(configured: str):
    with pytest.raises(RuntimeError, match="WORTHLY_CORS_ORIGINS"):
        main._parse_cors_origins(configured)


def test_cors_origins_use_safe_defaults_when_unset_or_blank():
    assert main._parse_cors_origins(None) == main.DEFAULT_CORS_ORIGINS
    assert main._parse_cors_origins("  ") == main.DEFAULT_CORS_ORIGINS


def test_cors_preflight_allows_configured_frontend_and_required_headers(client: ApiTestClient):
    response: Response = client.options(
        "/api/products",
        headers={
            "Origin": "https://benoj67.github.io",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://benoj67.github.io"
    assert "POST" in response.headers["access-control-allow-methods"]
    allowed_headers: str = response.headers["access-control-allow-headers"].lower()
    assert "authorization" in allowed_headers
    assert "content-type" in allowed_headers
    assert "*" not in response.headers["access-control-allow-methods"]


def test_cors_preflight_rejects_unconfigured_frontend_origin(client: ApiTestClient):
    response: Response = client.options(
        "/api/products",
        headers={
            "Origin": "https://untrusted.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_openapi_contract_exposes_core_comparison_routes(client: ApiTestClient):
    response: Response = client.get("/openapi.json")

    assert response.status_code == 200
    document: dict[str, Any] = response.json()
    paths: dict[str, Any] = document["paths"]
    assert {
        "/api/health",
        "/api/products",
        "/api/products/{product_id}/compare",
        "/api/products/{product_id}/analytics",
        "/api/products/{product_id}/deal-score",
    }.issubset(paths)
    assert "get" in paths["/api/products"]
    assert "get" in paths["/api/products/{product_id}/compare"]


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "//store.example/product",
        "https://user:password@store.example/product",
        "https://store.example\\\\@evil.example/product",
        "https://store.example:invalid/product",
        " https://store.example/product path ",
    ],
)
def test_manual_retailer_and_price_urls_reject_unsafe_values(url: str):
    with pytest.raises(ValueError):
        schemas.RetailerCreate(name="Example Store", website=url)
    with pytest.raises(ValueError):
        schemas.ProductPriceCreate(
            product_id=1,
            retailer_id=1,
            price=Decimal("19.99"),
            product_url=url,
        )


def test_manual_retailer_and_price_urls_accept_http_and_https():
    retailer = schemas.RetailerCreate(name="Example Store", website="https://store.example")
    price = schemas.ProductPriceCreate(
        product_id=1,
        retailer_id=1,
        price=Decimal("19.99"),
        product_url="http://store.example/item",
    )

    assert retailer.website == "https://store.example"
    assert price.product_url == "http://store.example/item"


def test_manual_price_url_enforces_database_column_length():
    with pytest.raises(ValueError):
        schemas.ProductPriceCreate(
            product_id=1,
            retailer_id=1,
            price=Decimal("19.99"),
            product_url="https://store.example/" + "x" * 1000,
        )


@pytest.mark.parametrize(
    "url",
    [
        "https://evil.example/item",
        "https://ebay.ca@evil.example/item",
        "https://user@ebay.ca/item",
        "https://ebay.ca\\\\@evil.example/item",
        "http://www.ebay.ca/item",
    ],
)
def test_ebay_listing_links_reject_unsafe_or_untrusted_urls(url: str):
    with pytest.raises(ValueError):
        schemas.EbayListingImport(
            item_id="v1|12345|0",
            title="Example Laptop",
            price=Decimal("899.99"),
            currency="CAD",
            buying_options=["FIXED_PRICE"],
            item_url=url,
        )


def test_ebay_image_url_requires_https_and_rejects_credentials():
    payload: dict[str, Any] = {
        "item_id": "v1|12345|0",
        "title": "Example Laptop",
        "price": Decimal("899.99"),
        "currency": "CAD",
        "buying_options": ["FIXED_PRICE"],
        "item_url": "https://www.ebay.ca/itm/12345",
    }
    with pytest.raises(ValueError):
        schemas.EbayListingImport(**payload, image_url="http://images.example/item.jpg")
    with pytest.raises(ValueError):
        schemas.EbayListingImport(**payload, image_url="https://user@images.example/item.jpg")


def test_affiliate_click_endpoint_records_privacy_safe_event(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
):
    def allow_click(_client_key: str) -> bool:
        return True

    monkeypatch.setattr(main, "_consume_affiliate_click_quota", allow_click)

    response: Response = client.post(
        "/api/affiliate-clicks",
        json={
            "retailer": "  Example Retailer  ",
            "placement": "product_comparison",
            "campaign": "  winter  ",
        },
    )

    assert response.status_code == 202
    assert response.json() == {"accepted": True}

    session: Session = next(main.app.dependency_overrides[main.get_db]())
    try:
        event = session.query(models.AffiliateClick).one()
        assert event.retailer == "Example Retailer"
        assert event.placement == "product_comparison"
        assert event.campaign == "winter"
        assert event.product_id is None
        assert "ip_address" not in models.AffiliateClick.__table__.columns
        assert "user_agent" not in models.AffiliateClick.__table__.columns
    finally:
        session.close()


def test_affiliate_click_endpoint_rejects_unknown_products(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
):
    def allow_click(_client_key: str) -> bool:
        return True

    monkeypatch.setattr(main, "_consume_affiliate_click_quota", allow_click)

    response: Response = client.post(
        "/api/affiliate-clicks",
        json={
            "product_id": 999,
            "retailer": "Example Retailer",
            "placement": "product_comparison",
        },
    )

    assert response.status_code == 404
    assert response.json() == {"detail": "Product not found"}

    session: Session = next(main.app.dependency_overrides[main.get_db]())
    try:
        assert session.query(models.AffiliateClick).count() == 0
    finally:
        session.close()


def test_affiliate_click_endpoint_enforces_rate_limit_and_retry_after(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
):
    def deny_click(_client_key: str) -> bool:
        return False

    monkeypatch.setattr(main, "_consume_affiliate_click_quota", deny_click)

    response: Response = client.post(
        "/api/affiliate-clicks",
        json={
            "retailer": "Example Retailer",
            "placement": "product_comparison",
        },
    )

    assert response.status_code == 429
    assert response.headers["retry-after"] == str(main.AFFILIATE_CLICK_WINDOW_SECONDS)
    assert response.json() == {"detail": "Too many click events. Please try again shortly."}


def test_admin_affiliate_click_summary_aggregates_only_recent_events(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "test-admin-token")
    session: Session = next(main.app.dependency_overrides[main.get_db]())
    try:
        product = models.Product(
            name="Affiliate Summary Product",
            category="Electronics",
        )
        session.add(product)
        session.flush()
        product_id = product.id
        now = datetime.now(UTC)
        session.add_all(
            [
                models.AffiliateClick(
                    product_id=product_id,
                    retailer="eBay",
                    placement="product_comparison",
                    created_at=now - timedelta(days=1),
                ),
                models.AffiliateClick(
                    product_id=product_id,
                    retailer="eBay",
                    placement="product_comparison",
                    created_at=now - timedelta(days=3),
                ),
                models.AffiliateClick(
                    retailer="Amazon",
                    placement="amazon_search",
                    created_at=now - timedelta(days=10),
                ),
                models.AffiliateClick(
                    retailer="Old Retailer",
                    placement="ebay_search",
                    created_at=now - timedelta(days=40),
                ),
            ]
        )
        session.commit()
    finally:
        session.close()

    response: Response = client.get(
        "/api/admin/affiliate-clicks/summary",
        headers={"Authorization": "Bearer test-admin-token"},
    )

    assert response.status_code == 200
    summary: dict[str, Any] = response.json()
    assert summary["last_7_days"] == 2
    assert summary["last_30_days"] == 3
    assert summary["by_retailer_30_days"] == [
        {"retailer": "eBay", "clicks": 2},
        {"retailer": "Amazon", "clicks": 1},
    ]
    assert summary["by_placement_30_days"] == [
        {"placement": "product_comparison", "clicks": 2},
        {"placement": "amazon_search", "clicks": 1},
    ]
    assert summary["top_products_30_days"] == [
        {
            "product_id": product_id,
            "product_name": "Affiliate Summary Product",
            "clicks": 2,
        }
    ]


def test_admin_verification_fails_closed_when_token_is_not_configured(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.delenv("WORTHLY_ADMIN_TOKEN", raising=False)

    response: Response = client.get("/api/admin/verify")

    assert response.status_code == 503
    assert response.json() == {"detail": "Admin access is not configured on the server."}


def test_admin_verification_rejects_an_incorrect_bearer_token(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "expected-admin-token")

    response: Response = client.get(
        "/api/admin/verify",
        headers={"Authorization": "Bearer incorrect-admin-token"},
    )

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json() == {"detail": "A valid admin token is required."}


def test_admin_verification_accepts_the_configured_bearer_token(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "expected-admin-token")

    response: Response = client.get(
        "/api/admin/verify",
        headers={"Authorization": "Bearer expected-admin-token"},
    )

    assert response.status_code == 200
    assert response.json() == {"authorized": True}


def test_amazon_public_search_forwards_normalized_query_and_pagination(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    captured: dict[str, Any] = {}

    def search_items(
        query: str,
        *,
        client_key: str,
        limit: int,
        offset: int,
        sort: str,
    ) -> dict[str, Any]:
        captured.update(
            {
                "query": query,
                "client_key": client_key,
                "limit": limit,
                "offset": offset,
                "sort": sort,
            }
        )
        return {"items": [{"asin": "B000000001"}], "total": 1}

    monkeypatch.setattr(amazon_api, "search_public_items", search_items)

    response: Response = client.get(
        "/api/amazon/search",
        params={"q": "  laptop  ", "limit": 5, "offset": 10, "sort": "price"},
    )

    assert response.status_code == 200
    assert response.json() == {"items": [{"asin": "B000000001"}], "total": 1}
    assert captured == {
        "query": "laptop",
        "client_key": "testclient",
        "limit": 5,
        "offset": 10,
        "sort": "price",
    }


def test_ebay_public_search_translates_upstream_errors_safely(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    def fail_search(*args: Any, **kwargs: Any) -> None:
        raise ebay_api.EbayApiError("eBay search is temporarily unavailable.", 503)

    monkeypatch.setattr(ebay_api, "search_public_items", fail_search)

    response: Response = client.get("/api/ebay/search", params={"q": "laptop"})

    assert response.status_code == 503
    assert response.json() == {"detail": "eBay search is temporarily unavailable."}


def test_catalogue_marketplace_search_forwards_filters_and_returns_count(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    captured: dict[str, Any] = {}
    offers: list[dict[str, Any]] = [
        {"product_id": 1, "retailer_name": "Amazon.ca", "price": "499.99"},
        {"product_id": 2, "retailer_name": "eBay.ca", "price": "479.99"},
    ]

    def search_offers(
        db: Session,
        query: str,
        *,
        limit: int,
        offset: int,
        sort_by: str,
    ) -> list[dict[str, Any]]:
        captured.update(
            {
                "query": query,
                "limit": limit,
                "offset": offset,
                "sort_by": sort_by,
            }
        )
        return offers

    monkeypatch.setattr(main.crud, "search_catalogue_offers", search_offers)

    response: Response = client.get(
        "/api/marketplace/catalogue-search",
        params={"q": "  monitor ", "limit": 25, "offset": 50, "sort": "price"},
    )

    assert response.status_code == 200
    assert response.json() == {"total_returned": 2, "items": offers}
    assert captured == {
        "query": "monitor",
        "limit": 25,
        "offset": 50,
        "sort_by": "price",
    }


def test_price_intelligence_endpoints_return_not_found_for_unknown_products(
    client: ApiTestClient,
):
    analytics: Response = client.get("/api/products/99999/analytics")
    deal_score: Response = client.get("/api/products/99999/deal-score")

    assert analytics.status_code == 404
    assert analytics.json()["detail"] == "Product not found"
    assert deal_score.status_code == 404
    assert deal_score.json()["detail"] == "Product not found"


def test_price_intelligence_endpoints_handle_products_without_price_history(
    client: ApiTestClient,
):
    from main import get_db

    session: Session = next(main.app.dependency_overrides[get_db]())
    product = models.Product(name="New Catalogue Product", category="Computers")
    session.add(product)
    session.commit()
    product_id = product.id
    session.close()

    analytics: Response = client.get(f"/api/products/{product_id}/analytics")
    deal_score: Response = client.get(f"/api/products/{product_id}/deal-score")

    assert analytics.status_code == 200
    assert analytics.json() == {
        "price_count": 0,
        "current_price": None,
        "average_price": None,
        "lowest_price": None,
        "highest_price": None,
    }
    assert deal_score.status_code == 200
    assert deal_score.json() is None


def _coverage_rakuten_feed() -> bytes:
    fields = [
        "product-1",
        "Example Product",
        "sku-1",
        "Electronics",
        "Audio",
        "https://merchant.example/product",
        "https://images.example/product.jpg",
        "https://tracking.example/click",
        "Short description",
        "Long description",
        "",
        "",
        "19.99",
        "24.99",
        "",
        "",
        "Example Brand",
        "",
        "audio",
        "MODEL-1",
        "Example Manufacturer",
        "Free shipping",
        "in-stock",
        "012345678905",
        "40",
        "CAD",
        "",
        "<img />",
    ]
    fields.extend([""] * 10)
    return ("HDR|12345|Example Merchant|2026-12-29\n" + "|".join(fields) + "\nTRL|1\n").encode()


def _admin_headers() -> dict[str, str]:
    return {"Authorization": "Bearer coverage-admin-token"}


def test_database_health_returns_connected(client: ApiTestClient):
    response: Response = client.get("/api/db-health")
    assert response.status_code == 200
    assert response.json() == {"database": "connected"}


def test_database_health_fails_safely_when_connection_raises(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    def fail_connect():
        raise RuntimeError("private database details")

    monkeypatch.setattr(main.engine, "connect", fail_connect)
    response: Response = client.get("/api/db-health")
    assert response.status_code == 503
    assert response.json() == {"database": "disconnected"}
    assert "private database details" not in response.text


def test_admin_ebay_search_trims_query_and_returns_results(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    captured: dict[str, Any] = {}

    def search(query: str, *, limit: int, offset: int):
        captured.update(query=query, limit=limit, offset=offset)
        return {"items": [{"title": "Example"}], "total": 1}

    monkeypatch.setattr(main.ebay_api, "search_items", search)
    response: Response = client.get(
        "/api/admin/ebay/search?q=%20%20laptop%20&limit=5&offset=10",
        headers=_admin_headers(),
    )
    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert captured == {"query": "laptop", "limit": 5, "offset": 10}


def test_admin_ebay_search_translates_provider_error(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")

    def fail(*args: Any, **kwargs: Any):
        raise ebay_api.EbayApiError("Provider unavailable", 503)

    monkeypatch.setattr(main.ebay_api, "search_items", fail)
    response: Response = client.get("/api/admin/ebay/search?q=laptop", headers=_admin_headers())
    assert response.status_code == 503
    assert response.json() == {"detail": "Provider unavailable"}


def test_admin_ebay_import_enriches_gtin_and_returns_import_result(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    captured: dict[str, Any] = {}

    def get_gtin(item_id: str) -> str:
        return "012345678905"

    monkeypatch.setattr(main.ebay_api, "get_item_gtin", get_gtin)

    def import_listing(db: Session, listing: schemas.EbayListingImport):
        captured["listing"] = listing
        return {"product_id": 1, "offer_id": 2, "created": True, "price_recorded": True}

    monkeypatch.setattr(main.crud, "import_ebay_listing", import_listing)
    response: Response = client.post(
        "/api/admin/ebay/import",
        headers=_admin_headers(),
        json={
            "item_id": "v1|12345|0",
            "title": "Example Laptop",
            "price": "899.99",
            "currency": "CAD",
            "buying_options": ["FIXED_PRICE"],
            "item_url": "https://www.ebay.ca/itm/12345",
        },
    )
    assert response.status_code == 200
    assert response.json()["product_id"] == 1
    assert captured["listing"].gtin == "012345678905"


@pytest.mark.parametrize(
    ("failure", "expected_status", "expected_detail"),
    [
        ("provider", 503, "eBay item details unavailable"),
        ("conflict", 409, "GTIN conflict"),
        ("unexpected", 500, "Unable to import this eBay listing."),
    ],
)
def test_admin_ebay_import_translates_failures_and_rolls_back(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
    expected_status: int,
    expected_detail: str,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    if failure == "provider":

        def fail_gtin(item_id: str):
            raise ebay_api.EbayApiError("eBay item details unavailable", 503)

        monkeypatch.setattr(main.ebay_api, "get_item_gtin", fail_gtin)
    else:

        def get_missing_gtin(item_id: str) -> None:
            return None

        monkeypatch.setattr(main.ebay_api, "get_item_gtin", get_missing_gtin)

        def fail_import(db: Session, listing: schemas.EbayListingImport):
            if failure == "conflict":
                raise ValueError("GTIN conflict")
            raise RuntimeError("internal detail")

        monkeypatch.setattr(main.crud, "import_ebay_listing", fail_import)

    response: Response = client.post(
        "/api/admin/ebay/import",
        headers=_admin_headers(),
        json={
            "item_id": "v1|12345|0",
            "title": "Example Laptop",
            "price": "899.99",
            "currency": "CAD",
            "buying_options": ["FIXED_PRICE"],
            "item_url": "https://www.ebay.ca/itm/12345",
        },
    )
    assert response.status_code == expected_status
    assert response.json() == {"detail": expected_detail}
    assert "internal detail" not in response.text


def test_rakuten_preview_accepts_plain_text_and_does_not_write_database(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    session: Session = next(main.app.dependency_overrides[main.get_db]())
    retailer = models.Retailer(name="Example Retailer")
    session.add(retailer)
    session.commit()
    retailer_id = retailer.id
    session.close()

    before = main.crud.get_products
    response: Response = client.post(
        f"/api/admin/imports/rakuten/preview?retailer_id={retailer_id}&expected_merchant_id=12345",
        headers=_admin_headers(),
        content=_coverage_rakuten_feed(),
    )
    assert response.status_code == 200
    assert response.json()["valid"] is True
    assert response.json()["record_count"] == 1
    assert response.json()["records_with_upc"] == 1
    assert response.json()["database_changed"] is False
    assert before is main.crud.get_products


def test_rakuten_preview_accepts_gzip_and_delta_flag(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    import gzip

    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    session: Session = next(main.app.dependency_overrides[main.get_db]())
    retailer = models.Retailer(name="Example Retailer")
    session.add(retailer)
    session.commit()
    retailer_id = retailer.id
    session.close()

    source = _coverage_rakuten_feed().decode().replace("|TRL|", "|TRL|")
    fields = source.splitlines()[1].split("|")
    fields.append("U")
    delta = "HDR|12345|Example Merchant|2026-12-29\n" + "|".join(fields) + "\nTRL|1\n"
    response: Response = client.post(
        f"/api/admin/imports/rakuten/preview?retailer_id={retailer_id}&expected_merchant_id=12345&is_delta=true",
        headers=_admin_headers(),
        content=gzip.compress(delta.encode()),
    )
    assert response.status_code == 200
    assert response.json()["is_delta"] is True


@pytest.mark.parametrize(
    ("body", "expected_detail"),
    [
        (b"", "Feed file is empty."),
        (b"not a feed", "appeared before header"),
        (b"\xff", "utf-8"),
    ],
)
def test_rakuten_preview_rejects_empty_malformed_and_non_utf8_feeds(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
    body: bytes,
    expected_detail: str,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    response: Response = client.post(
        "/api/admin/imports/rakuten/preview?retailer_id=1&expected_merchant_id=12345",
        headers=_admin_headers(),
        content=body,
    )
    assert response.status_code == 400
    assert expected_detail in response.json()["detail"]


def test_rakuten_preview_rejects_wrong_merchant_and_missing_retailer(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    mismatch: Response = client.post(
        "/api/admin/imports/rakuten/preview?retailer_id=1&expected_merchant_id=wrong",
        headers=_admin_headers(),
        content=_coverage_rakuten_feed(),
    )
    missing: Response = client.post(
        "/api/admin/imports/rakuten/preview?retailer_id=999&expected_merchant_id=12345",
        headers=_admin_headers(),
        content=_coverage_rakuten_feed(),
    )
    assert mismatch.status_code == 400
    assert "does not match" in mismatch.json()["detail"]
    assert missing.status_code == 400
    assert "retailer does not exist" in missing.json()["detail"]


def test_rakuten_import_calls_importer_for_valid_feed(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    captured: dict[str, Any] = {}

    def import_catalog(db: Session, catalog: Any, retailer_id: int):
        captured.update(catalog=catalog, retailer_id=retailer_id)
        return {"created": 1, "updated": 0, "skipped": 0}

    monkeypatch.setattr(main, "import_rakuten_catalog", import_catalog)
    response: Response = client.post(
        "/api/admin/imports/rakuten?retailer_id=7&expected_merchant_id=12345",
        headers=_admin_headers(),
        content=_coverage_rakuten_feed(),
    )
    assert response.status_code == 200
    assert response.json()["created"] == 1
    assert captured["retailer_id"] == 7
    assert captured["catalog"].merchant_id == "12345"


def test_rakuten_import_rolls_back_on_importer_failure(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")

    def fail_import(db: Session, catalog: Any, retailer_id: int):
        raise RuntimeError("database internals")

    monkeypatch.setattr(main, "import_rakuten_catalog", fail_import)
    response: Response = client.post(
        "/api/admin/imports/rakuten?retailer_id=7&expected_merchant_id=12345",
        headers=_admin_headers(),
        content=_coverage_rakuten_feed(),
    )
    assert response.status_code == 500
    assert response.json() == {"detail": "Rakuten feed import failed."}
    assert "database internals" not in response.text


def test_rakuten_import_rejects_merchant_mismatch_without_importing(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")

    def unexpected_import(*args: Any, **kwargs: Any) -> None:
        pytest.fail("Importer must not run for a mismatched merchant")

    monkeypatch.setattr(main, "import_rakuten_catalog", unexpected_import)
    response: Response = client.post(
        "/api/admin/imports/rakuten?retailer_id=7&expected_merchant_id=other",
        headers=_admin_headers(),
        content=_coverage_rakuten_feed(),
    )
    assert response.status_code == 400
    assert "Advertiser ID mismatch" in response.json()["detail"]


def test_root_and_catalogue_read_routes_have_stable_contracts(client: ApiTestClient):
    root: Response = client.get("/")
    assert root.status_code == 200
    assert root.json() == {"message": "Welcome to the Worthly API", "status": "running"}

    session: Session = next(main.app.dependency_overrides[main.get_db]())
    product = models.Product(name="Coverage Product", brand="Example", category="Computers")
    retailer = models.Retailer(name="Coverage Retailer", website="https://retailer.example")
    session.add_all([product, retailer])
    session.commit()
    product_id = product.id
    session.close()

    product_response: Response = client.get(f"/api/products/{product_id}")
    categories: Response = client.get("/api/categories")
    retailers: Response = client.get("/api/retailers")
    missing: Response = client.get("/api/products/999999")

    assert product_response.status_code == 200
    assert product_response.json()["name"] == "Coverage Product"
    assert categories.json() == ["Computers"]
    assert retailers.json()[0]["name"] == "Coverage Retailer"
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Product not found"


def test_admin_catalogue_health_and_duplicate_candidate_routes(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    session: Session = next(main.app.dependency_overrides[main.get_db]())
    session.add(models.Product(name="Admin Catalogue Product", category="Electronics"))
    session.commit()
    session.close()

    headers = _admin_headers()
    health: Response = client.get("/api/admin/catalogue-health", headers=headers)
    duplicates: Response = client.get(
        "/api/admin/catalogue-duplicate-candidates?limit=25", headers=headers
    )

    assert health.status_code == 200
    assert isinstance(health.json(), dict)
    assert duplicates.status_code == 200
    assert isinstance(duplicates.json(), dict)


def test_admin_product_retailer_and_price_write_routes(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    headers = _admin_headers()

    created_product: Response = client.post(
        "/api/products",
        headers=headers,
        json={"name": "Created Through API", "brand": "Worthly", "category": "Electronics"},
    )
    created_retailer: Response = client.post(
        "/api/retailers",
        headers=headers,
        json={"name": "Created Retailer", "website": "https://store.example"},
    )
    assert created_product.status_code == 200
    assert created_retailer.status_code == 200

    product_id = created_product.json()["id"]
    retailer_id = created_retailer.json()["id"]
    created_price: Response = client.post(
        "/api/prices",
        headers=headers,
        json={
            "product_id": product_id,
            "retailer_id": retailer_id,
            "price": "29.99",
            "currency": "CAD",
            "product_url": "https://store.example/product",
        },
    )
    prices: Response = client.get(f"/api/products/{product_id}/prices")

    assert created_price.status_code == 200
    assert created_price.json()["price"] == "29.99"
    assert prices.status_code == 200
    assert len(prices.json()) == 1

    missing_price: Response = client.post(
        "/api/prices",
        headers=headers,
        json={
            "product_id": 999999,
            "retailer_id": retailer_id,
            "price": "29.99",
            "currency": "CAD",
        },
    )
    missing_product_prices: Response = client.get("/api/products/999999/prices")
    assert missing_price.status_code == 404
    assert missing_price.json()["detail"] == "Product or retailer not found"
    assert missing_product_prices.status_code == 404
    assert missing_product_prices.json()["detail"] == "Product not found"


def test_product_identifier_routes_cover_create_read_and_conflict(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    session: Session = next(main.app.dependency_overrides[main.get_db]())
    product = models.Product(name="Identifier API Product", category="Electronics")
    other_product = models.Product(name="Other Identifier Product", category="Electronics")
    session.add_all([product, other_product])
    session.commit()
    product_id = product.id
    other_product_id = other_product.id
    session.close()

    payload = {"identifier_type": "GTIN", "identifier_value": "4006381333931"}
    created: Response = client.post(
        f"/api/products/{product_id}/identifiers", headers=_admin_headers(), json=payload
    )
    listed: Response = client.get(f"/api/products/{product_id}/identifiers")
    duplicate: Response = client.post(
        f"/api/products/{other_product_id}/identifiers", headers=_admin_headers(), json=payload
    )
    missing: Response = client.get("/api/products/999999/identifiers")

    assert created.status_code == 201
    assert created.json()["identifier_value"] == "4006381333931"
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert duplicate.status_code == 409
    assert missing.status_code == 404


@pytest.mark.parametrize(
    "path",
    [
        "/api/admin/amazon/status",
        "/api/admin/ebay/status",
    ],
)
def test_admin_retailer_status_routes_return_safe_configuration(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch, path: str
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    if path.endswith("amazon/status"):
        monkeypatch.setattr(
            main.amazon_api,
            "configuration_status",
            lambda: {"configured": False, "marketplace": "www.amazon.ca"},
        )
    else:
        monkeypatch.setattr(
            main.ebay_api,
            "configuration_status",
            lambda: {"configured": False, "marketplace_id": "EBAY_CA"},
        )

    response: Response = client.get(path, headers=_admin_headers())
    assert response.status_code == 200
    assert response.json()["configured"] is False
    assert "secret" not in response.text.lower()


@pytest.mark.parametrize(
    ("path", "compressed"),
    [
        ("/api/admin/imports/rakuten/preview?retailer_id=1&expected_merchant_id=12345", False),
        ("/api/admin/imports/rakuten?retailer_id=1&expected_merchant_id=12345", False),
    ],
)
def test_rakuten_upload_routes_reject_oversized_streams_before_parsing(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    compressed: bool,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    monkeypatch.setattr(main, "MAX_RAKUTEN_FEED_BYTES", 4)
    body = b"12345"
    if compressed:
        import gzip

        body = gzip.compress(body)
    response: Response = client.post(path, headers=_admin_headers(), content=body)
    assert response.status_code == 413
    assert response.json()["detail"] == "Feed exceeds the 25 MB upload limit."


@pytest.mark.parametrize(
    ("endpoint", "body"),
    [
        ("preview", b"\\x1f\\x8bnot-gzip"),
        ("import", b"\\x1f\\x8bnot-gzip"),
    ],
)
def test_rakuten_upload_routes_translate_corrupt_gzip(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
    endpoint: str,
    body: bytes,
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    response: Response = client.post(
        (
            "/api/admin/imports/rakuten/preview?retailer_id=1&expected_merchant_id=12345"
            if endpoint == "preview"
            else "/api/admin/imports/rakuten?retailer_id=1&expected_merchant_id=12345"
        ),
        headers=_admin_headers(),
        content=body,
    )
    assert response.status_code == 400


def test_affiliate_click_quota_discards_expired_timestamps_for_active_client(
    monkeypatch: pytest.MonkeyPatch,
):
    from collections import deque

    monkeypatch.setattr(
        main,
        "_affiliate_click_requests",
        {"active-client": deque([30.0, 95.0])},
    )
    monkeypatch.setattr(main, "_last_affiliate_click_cleanup", 100.0)

    assert main._consume_affiliate_click_quota("active-client", now=100.0) is True
    assert list(main._affiliate_click_requests["active-client"]) == [95.0, 100.0]


def test_cors_parser_uses_default_origins_when_configuration_is_empty():
    assert main._parse_cors_origins("") == main.DEFAULT_CORS_ORIGINS


def test_get_db_closes_session_when_generator_finishes(monkeypatch: pytest.MonkeyPatch):
    from unittest.mock import MagicMock

    fake_session = MagicMock(spec=Session)
    monkeypatch.setattr(main, "SessionLocal", lambda: cast(Session, fake_session))

    dependency = main.get_db()
    assert next(dependency) is fake_session
    with pytest.raises(StopIteration):
        next(dependency)
    fake_session.close.assert_called_once()


def test_create_identifier_route_returns_not_found_for_missing_product(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    response = client.post(
        "/api/products/999999/identifiers",
        headers=_admin_headers(),
        json={"identifier_type": "GTIN", "identifier_value": "4006381333931"},
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "Product not found"


def test_rakuten_import_route_rejects_empty_upload(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    response = client.post(
        "/api/admin/imports/rakuten?retailer_id=1&expected_merchant_id=12345",
        headers=_admin_headers(),
        content=b"",
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "Feed file is empty."


@pytest.mark.parametrize(
    "path",
    [
        "/api/admin/imports/rakuten/preview?retailer_id=1&expected_merchant_id=12345",
        "/api/admin/imports/rakuten?retailer_id=1&expected_merchant_id=12345",
    ],
)
def test_rakuten_upload_routes_reject_decompressed_gzip_bombs(
    client: ApiTestClient,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
):
    import gzip

    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "coverage-admin-token")
    monkeypatch.setattr(main, "MAX_RAKUTEN_FEED_BYTES", 100)
    compressed = gzip.compress(b"A" * 101)
    assert len(compressed) < 100

    response = client.post(path, headers=_admin_headers(), content=compressed)

    assert response.status_code == 400
    assert response.json()["detail"] == "Decompressed feed exceeds the 25 MB limit"


def test_admin_route_fails_closed_when_server_token_is_not_configured(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.delenv("WORTHLY_ADMIN_TOKEN", raising=False)

    response: Response = client.get("/api/admin/verify")

    assert response.status_code == 503
    assert response.json() == {"detail": "Admin access is not configured on the server."}


def test_admin_route_rejects_an_incorrect_bearer_token(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "expected-admin-token")

    response: Response = client.get(
        "/api/admin/verify",
        headers={"Authorization": "Bearer incorrect-admin-token"},
    )

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json() == {"detail": "A valid admin token is required."}


def test_admin_route_accepts_the_configured_bearer_token(
    client: ApiTestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("WORTHLY_ADMIN_TOKEN", "expected-admin-token")

    response: Response = client.get(
        "/api/admin/verify",
        headers={"Authorization": "Bearer expected-admin-token"},
    )

    assert response.status_code == 200
    assert response.json() == {"authorized": True}


@pytest.mark.parametrize(
    "configured",
    [
        "https://example.com/path",
        "https://user:password@example.com",
        "ftp://example.com",
        "https://example.com?query=1",
        "https://example.com#fragment",
        "https://example.com:70000",
    ],
)
def test_cors_parser_rejects_non_origin_values(configured: str):
    with pytest.raises(RuntimeError, match="WORTHLY_CORS_ORIGINS contains an invalid origin"):
        main._parse_cors_origins(configured)


def test_cors_parser_normalizes_and_deduplicates_origins():
    assert main._parse_cors_origins(
        " HTTPS://Example.COM:443,https://example.com/,http://localhost:5173 "
    ) == ["https://example.com", "http://localhost:5173"]
