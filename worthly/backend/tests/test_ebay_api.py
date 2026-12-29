# pyright: reportPrivateUsage=false
import os
import sys
from pathlib import Path
from typing import Any

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

import ebay_api


@pytest.fixture(autouse=True)
def reset_token_cache(monkeypatch: pytest.MonkeyPatch):
    ebay_api.clear_token_cache()
    monkeypatch.delenv("EBAY_CLIENT_ID", raising=False)
    monkeypatch.delenv("EBAY_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("EBAY_EPN_CAMPAIGN_ID", raising=False)
    yield
    ebay_api.clear_token_cache()


def test_configuration_status_does_not_expose_secrets(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "public-client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "private-secret")
    result = ebay_api.configuration_status()
    assert result["configured"] is True
    assert result["marketplace_id"] == "EBAY_CA"
    assert result["affiliate_tracking_configured"] is False
    assert "private-secret" not in str(result)


def test_missing_credentials_fail_closed():
    with pytest.raises(ebay_api.EbayApiError) as error:
        ebay_api.get_application_token()
    assert error.value.status_code == 503


def test_search_supports_price_and_newest_sort_orders(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")
    requested_urls: list[str] = []

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        requested_urls.append(url)
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        return {"total": 0, "itemSummaries": []}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    ebay_api.search_items("laptop", sort="price")
    ebay_api.search_items("laptop", sort="newlyListed")
    ebay_api.search_items("laptop", sort="bestMatch")

    assert "sort=price" in requested_urls[1]
    assert "sort=newlyListed" in requested_urls[2]
    assert "sort=" not in requested_urls[3]


def test_search_mints_application_token_and_uses_canadian_marketplace(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")
    calls: list[Any] = []

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        calls.append((url, headers, body))
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        return {
            "total": 1,
            "itemSummaries": [
                {
                    "itemId": "v1|123|0",
                    "title": "Example GPU",
                    "price": {"value": "499.99", "currency": "CAD"},
                    "image": {"imageUrl": "https://example.com/gpu.jpg"},
                    "itemWebUrl": "https://www.ebay.ca/itm/123",
                    "condition": "New",
                    "seller": {"username": "seller"},
                    "itemCreationDate": "2026-12-26T10:00:00.000Z",
                    "buyingOptions": ["FIXED_PRICE"],
                }
            ],
        }

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    result = ebay_api.search_items("RTX 5070", limit=10)

    assert result["total"] == 1
    assert result["marketplace_id"] == "EBAY_CA"
    assert result["items"][0]["price"] == "499.99"
    assert result["items"][0]["currency"] == "CAD"
    assert result["items"][0]["item_url"] == "https://www.ebay.ca/itm/123"
    assert result["items"][0]["item_creation_date"] == "2026-12-26T10:00:00.000Z"
    assert calls[1][1]["Authorization"] == "Bearer temporary-token"
    assert calls[1][1]["X-EBAY-C-MARKETPLACE-ID"] == "EBAY_CA"
    assert "q=RTX+5070" in calls[1][0]


def test_affiliate_campaign_id_is_passed_only_when_configured(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")
    monkeypatch.setenv("EBAY_EPN_CAMPAIGN_ID", "1234567890")
    monkeypatch.setenv("EBAY_EPN_REFERENCE_ID", "worthly-search")

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        assert headers["X-EBAY-C-ENDUSERCTX"] == (
            "affiliateCampaignId=1234567890,affiliateReferenceId=worthly-search"
        )
        return {"total": 0, "itemSummaries": []}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    result = ebay_api.search_items("laptop")
    assert result["affiliate_tracking_enabled"] is True


def test_invalid_affiliate_campaign_id_is_rejected(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")
    monkeypatch.setenv("EBAY_EPN_CAMPAIGN_ID", "not-a-campaign")

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        return {"access_token": "token", "expires_in": 7200}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    with pytest.raises(ebay_api.EbayApiError):
        ebay_api.search_items("laptop")


def test_get_item_gtin_requests_compact_details(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")
    calls: list[Any] = []

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        calls.append((url, headers, body))
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        return {"gtin": "012345678905"}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    gtin = ebay_api.get_item_gtin("v1|12345|0")

    assert gtin == "012345678905"
    assert "/item/v1%7C12345%7C0?fieldgroups=COMPACT" in calls[1][0]
    assert calls[1][1]["X-EBAY-C-MARKETPLACE-ID"] == "EBAY_CA"


def test_get_item_gtin_returns_none_when_not_supplied(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        return {}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    assert ebay_api.get_item_gtin("v1|12345|0") is None


def test_search_uses_gtin_parameter_without_keyword_query(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")
    calls: list[Any] = []

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        calls.append((url, headers, body))
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        return {"total": 0, "itemSummaries": []}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    result = ebay_api.search_items("", gtin="012345678905")

    assert result["total"] == 0
    assert "gtin=012345678905" in calls[1][0]
    assert "q=" not in calls[1][0]


def test_public_search_passes_supported_marketplace_filters(monkeypatch: pytest.MonkeyPatch):
    ebay_api.clear_public_search_cache()
    captured: list[tuple[str, dict[str, Any]]] = []

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        captured.append((query, kwargs))
        return {"total": 0, "items": []}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    ebay_api.search_public_items(
        "laptop",
        client_key="filter-test",
        condition="NEW",
        buying_option="FIXED_PRICE",
        item_location="CA",
        min_price="100",
        max_price="900.5",
        free_shipping=True,
    )

    assert captured[0][0] == "laptop"
    assert captured[0][1]["filters"] == [
        "conditions:{NEW}",
        "buyingOptions:{FIXED_PRICE}",
        "itemLocationCountry:CA",
        "price:[100.00..900.50]",
        "priceCurrency:CAD",
        "maxDeliveryCost:0",
    ]


@pytest.mark.parametrize(
    "kwargs",
    [
        {"condition": "BROKEN"},
        {"buying_option": "BEST_OFFER"},
        {"item_location": "US"},
        {"min_price": "-1"},
        {"max_price": "1000001"},
        {"min_price": "not-a-price"},
        {"min_price": "500", "max_price": "100"},
    ],
)
def test_public_search_rejects_invalid_marketplace_filters(kwargs: dict[str, Any]):
    with pytest.raises(ebay_api.EbayApiError) as error:
        ebay_api.search_public_items("laptop", client_key="invalid-filter-test", **kwargs)
    assert error.value.status_code == 400


def test_public_search_cache_separates_filter_combinations(monkeypatch: pytest.MonkeyPatch):
    ebay_api.clear_public_search_cache()
    calls: list[Any] = []

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(kwargs.get("filters"))
        return {"total": 0, "items": []}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    ebay_api.search_public_items("laptop", client_key="cache-filter-test")
    ebay_api.search_public_items("laptop", client_key="cache-filter-test", condition="NEW")
    ebay_api.search_public_items("laptop", client_key="cache-filter-test", condition="NEW")

    assert calls == [[], ["conditions:{NEW}"]]


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "http://api.ebay.com/buy/browse/v1/item_summary/search",
        "https://attacker.example/buy/browse/v1/item_summary/search",
        "https://api.ebay.com:444/buy/browse/v1/item_summary/search",
    ],
)
def test_request_rejects_non_provider_urls(url: str) -> None:
    with pytest.raises(ebay_api.EbayApiError):
        ebay_api._request_json(url, {})
