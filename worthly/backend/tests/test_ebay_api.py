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


def test_request_json_decodes_object_and_rejects_non_object_responses(
    monkeypatch: pytest.MonkeyPatch,
):
    class FakeResponse:
        def __init__(self, payload: bytes):
            self.payload = payload

        def __enter__(self) -> "FakeResponse":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def read(self) -> bytes:
            return self.payload

    def fake_urlopen(*args: Any, **kwargs: Any) -> FakeResponse:
        return FakeResponse(b'{"items":[]}')

    monkeypatch.setattr(ebay_api, "urlopen", fake_urlopen)
    assert ebay_api._request_json(ebay_api.EBAY_TOKEN_URL, {}) == {"items": []}

    for payload in (b"[]", b"not-json", b"\xff"):

        def invalid_urlopen(*args: Any, payload: bytes = payload, **kwargs: Any) -> FakeResponse:
            return FakeResponse(payload)

        monkeypatch.setattr(ebay_api, "urlopen", invalid_urlopen)
        with pytest.raises(ebay_api.EbayApiError, match="unexpected response"):
            ebay_api._request_json(ebay_api.EBAY_TOKEN_URL, {})


@pytest.mark.parametrize(
    ("status", "expected_status", "expected_message"),
    [
        (401, 502, "rejected the credentials"),
        (403, 502, "rejected the credentials"),
        (429, 503, "rate limit"),
        (500, 503, "temporarily unavailable"),
        (400, 502, "rejected the request"),
    ],
)
def test_request_json_translates_provider_http_errors(
    monkeypatch: pytest.MonkeyPatch,
    status: int,
    expected_status: int,
    expected_message: str,
):
    from email.message import Message
    from urllib.error import HTTPError

    def reject(*args: Any, **kwargs: Any) -> None:
        raise HTTPError(ebay_api.EBAY_TOKEN_URL, status, "Private provider detail", Message(), None)

    monkeypatch.setattr(ebay_api, "urlopen", reject)
    with pytest.raises(ebay_api.EbayApiError, match=expected_message) as error:
        ebay_api._request_json(ebay_api.EBAY_TOKEN_URL, {})
    assert error.value.status_code == expected_status
    assert "Private provider detail" not in str(error.value)


@pytest.mark.parametrize("failure", ["url", "timeout"])
def test_request_json_translates_network_failures(monkeypatch: pytest.MonkeyPatch, failure: str):
    from urllib.error import URLError

    def fail(*args: Any, **kwargs: Any) -> None:
        if failure == "url":
            raise URLError("private network details")
        raise TimeoutError("private timeout details")

    monkeypatch.setattr(ebay_api, "urlopen", fail)
    with pytest.raises(ebay_api.EbayApiError, match="Unable to reach eBay") as error:
        ebay_api._request_json(ebay_api.EBAY_TOKEN_URL, {})
    assert error.value.status_code == 503
    assert "private" not in str(error.value)


def test_token_rejects_invalid_provider_payload(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")

    def invalid_token(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"access_token": "", "expires_in": "3600"}

    monkeypatch.setattr(ebay_api, "_request_json", invalid_token)
    with pytest.raises(ebay_api.EbayApiError, match="invalid application token"):
        ebay_api.get_application_token()


def test_get_item_gtin_extracts_first_string_from_provider_list(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")
    calls: list[str] = []

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        calls.append(url)
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        return {"gtin": [None, 123, " 012345678905 ", "4006381333931"]}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    assert ebay_api.get_item_gtin("item|id") == "012345678905"
    assert "%7C" in calls[1]


def test_get_item_gtin_ignores_non_string_and_blank_values(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        if url == ebay_api.EBAY_TOKEN_URL:
            return {"access_token": "temporary-token", "expires_in": 7200}
        return {"gtin": [None, 123, "  "]}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    assert ebay_api.get_item_gtin("item-id") is None


def test_item_normalization_uses_affiliate_url_and_shipping_cost():
    item = {
        "itemId": "v1|123|0",
        "title": "Example Item",
        "price": {"value": "12.50", "currency": "CAD"},
        "image": {"imageUrl": "https://images.example/item.jpg"},
        "itemAffiliateWebUrl": "https://www.ebay.ca/itm/affiliate",
        "itemWebUrl": "https://www.ebay.ca/itm/item",
        "shippingOptions": [{"shippingCost": {"value": "4.99"}}],
        "seller": {"username": "seller"},
        "itemLocation": {"country": "CA"},
    }
    normalized = ebay_api._normalise_item(item)
    assert normalized["item_url"] == "https://www.ebay.ca/itm/affiliate"
    assert normalized["affiliate_url"] == "https://www.ebay.ca/itm/affiliate"
    assert normalized["shipping_cost"] == "4.99"
    assert normalized["item_location"] == "CA"


def test_item_normalization_handles_missing_optional_fields():
    normalized = ebay_api._normalise_item({})
    assert normalized["item_id"] is None
    assert normalized["price"] is None
    assert normalized["shipping_cost"] == "4.99"
    assert normalized["buying_options"] == []
    assert normalized["item_url"] is None


def test_search_items_rejects_unsupported_sort_before_provider_request(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(ebay_api, "get_application_token", lambda: "token")
    with pytest.raises(ebay_api.EbayApiError, match="Unsupported sort order"):
        ebay_api.search_items("laptop", sort="unsupported")


def test_search_items_omits_affiliate_reference_when_blank(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EBAY_EPN_CAMPAIGN_ID", "1234567890")
    monkeypatch.setenv("EBAY_EPN_REFERENCE_ID", "   ")
    monkeypatch.setattr(ebay_api, "get_application_token", lambda: "token")
    captured: dict[str, Any] = {}

    def fake_request(
        url: str, headers: dict[str, str], body: bytes | None = None
    ) -> dict[str, Any]:
        captured.update(url=url, headers=headers)
        return {"itemSummaries": []}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)
    result = ebay_api.search_items("laptop", filters=["conditions:{NEW}"])
    assert result["affiliate_tracking_enabled"] is True
    assert captured["headers"]["X-EBAY-C-ENDUSERCTX"] == "affiliateCampaignId=1234567890"
    assert "filter=conditions%3A%7BNEW%7D" in captured["url"]


def test_public_search_uses_gtin_search_for_valid_gtin(monkeypatch: pytest.MonkeyPatch):
    ebay_api.clear_public_search_cache()
    captured: dict[str, Any] = {}

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        captured.update(query=query, **kwargs)
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    ebay_api.search_public_items("012345678905", client_key="gtin-client")
    assert captured["query"] == ""
    assert captured["gtin"] == "012345678905"


@pytest.mark.parametrize(
    ("query", "kwargs"),
    [
        (" ", {}),
        ("x", {}),
        ("x" * 81, {}),
        ("laptop", {"limit": 0}),
        ("laptop", {"limit": 51}),
        ("laptop", {"offset": -1}),
        ("laptop", {"offset": 201}),
        ("laptop", {"limit": 3, "offset": 2}),
        ("laptop", {"sort": "unsupported"}),
    ],
)
def test_public_search_rejects_invalid_query_pagination_and_sort(
    query: str, kwargs: dict[str, Any]
):
    with pytest.raises(ebay_api.EbayApiError) as error:
        ebay_api.search_public_items(query, client_key="invalid-query-client", **kwargs)
    assert error.value.status_code == 400


def test_public_search_expires_cache_and_cleans_inactive_client_quota(
    monkeypatch: pytest.MonkeyPatch,
):
    ebay_api.clear_public_search_cache()
    monkeypatch.setattr(ebay_api, "_PUBLIC_SEARCH_MAX_CLIENTS", 2)
    clock = [100.0]
    calls: list[str] = []

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(query)
        return {"items": [], "total": len(calls)}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    monkeypatch.setattr(ebay_api.time, "monotonic", lambda: clock[0])
    first = ebay_api.search_public_items("first laptop", client_key="client-1")
    ebay_api.search_public_items("second laptop", client_key="client-2")
    ebay_api.search_public_items("third laptop", client_key="client-3")
    assert "client-1" not in ebay_api._public_search_requests
    assert len(ebay_api._public_search_requests) == 2

    clock[0] += ebay_api._PUBLIC_SEARCH_CACHE_TTL_SECONDS + 1
    fourth = ebay_api.search_public_items("first laptop", client_key="client-4")
    assert first["total"] == 1
    assert fourth["total"] == 4
    assert set(ebay_api._public_search_requests) == {"client-4"}
    assert calls == ["first laptop", "second laptop", "third laptop", "first laptop"]


def test_public_search_removes_failed_inflight_request_and_allows_retry(
    monkeypatch: pytest.MonkeyPatch,
):
    ebay_api.clear_public_search_cache()
    calls = 0

    def flaky_search(query: str, **kwargs: Any) -> dict[str, Any]:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise ebay_api.EbayApiError("temporary upstream failure", status_code=503)
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", flaky_search)
    with pytest.raises(ebay_api.EbayApiError, match="temporary upstream failure"):
        ebay_api.search_public_items("retry laptop", client_key="client-1")
    assert ebay_api._public_search_inflight == {}
    assert ebay_api.search_public_items("retry laptop", client_key="client-2") == {
        "items": [],
        "total": 0,
    }
    assert calls == 2


def test_ebay_api_rejects_malformed_url_port():
    with pytest.raises(ebay_api.EbayApiError, match="URL is invalid"):
        ebay_api._request_json("https://api.ebay.com:invalid/identity/v1/oauth2/token", {})


def test_public_search_translates_decimal_quantization_failure(
    monkeypatch: pytest.MonkeyPatch,
):
    from decimal import localcontext

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    with localcontext() as context:
        context.prec = 1
        with pytest.raises(ebay_api.EbayApiError, match="Enter a valid price in CAD"):
            ebay_api.search_public_items(
                "laptop",
                client_key="decimal-client",
                min_price="12.34",
            )


def test_application_token_rechecks_cache_after_acquiring_lock(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("EBAY_CLIENT_ID", "client-id")
    monkeypatch.setenv("EBAY_CLIENT_SECRET", "client-secret")

    class TokenRaceLock:
        def __enter__(self) -> "TokenRaceLock":
            ebay_api._cached_token = "token-refreshed-by-another-thread"
            ebay_api._token_expires_at = ebay_api.time.monotonic() + 3600
            return self

        def __exit__(self, *args: object) -> None:
            return None

    monkeypatch.setattr(ebay_api, "_cached_token", None)
    monkeypatch.setattr(ebay_api, "_token_expires_at", 0.0)
    monkeypatch.setattr(ebay_api, "_token_lock", TokenRaceLock())

    def unexpected_request(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise AssertionError("The lock-protected cache recheck should avoid a duplicate request")

    monkeypatch.setattr(ebay_api, "_request_json", unexpected_request)
    assert ebay_api.get_application_token() == "token-refreshed-by-another-thread"



def test_item_normalization_handles_malformed_provider_shapes():
    normalized = ebay_api._normalise_item(
        {
            "itemId": 123,
            "title": {"unexpected": "object"},
            "price": "not-an-object",
            "image": ["not", "an", "object"],
            "seller": None,
            "shippingOptions": [None, "invalid"],
            "buyingOptions": "FIXED_PRICE",
            "itemLocation": "Canada",
            "itemWebUrl": "https://www.ebay.ca/itm/123",
        }
    )

    assert normalized == {
        "item_id": None,
        "title": None,
        "price": None,
        "currency": None,
        "image_url": None,
        "item_url": "https://www.ebay.ca/itm/123",
        "affiliate_url": None,
        "condition": None,
        "seller": None,
        "shipping_cost": None,
        "buying_options": [],
        "item_location": None,
        "item_creation_date": None,
    }


def test_item_normalization_filters_malformed_shipping_and_buying_options():
    normalized = ebay_api._normalise_item(
        {
            "price": {"value": "12.50", "currency": "CAD"},
            "shippingOptions": ["invalid", {"shippingCost": {"value": "4.99"}}],
            "buyingOptions": ["FIXED_PRICE", None, 123],
            "itemLocation": {"country": "CA"},
        }
    )

    assert normalized["price"] == "12.50"
    assert normalized["currency"] == "CAD"
    assert normalized["shipping_cost"] is None
    assert normalized["buying_options"] == ["FIXED_PRICE"]
    assert normalized["item_location"] == "CA"



@pytest.mark.parametrize(
    "item_summaries",
    [
        None,
        {"itemId": "not-a-list"},
        ["not-an-object", None, {"itemId": "valid-shape", "title": "Valid item"}],
    ],
)
def test_search_items_handles_malformed_item_collections(
    monkeypatch: pytest.MonkeyPatch,
    item_summaries: object,
):
    monkeypatch.setattr(ebay_api, "get_application_token", lambda: "temporary-token")
    def fake_request(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"total": "invalid", "itemSummaries": item_summaries}

    monkeypatch.setattr(ebay_api, "_request_json", fake_request)

    result = ebay_api.search_items("laptop")

    expected_items = (
        [{"item_id": "valid-shape", "title": "Valid item"}]
        if isinstance(item_summaries, list)
        else []
    )
    assert len(result["items"]) == len(expected_items)
    assert result["total"] == 0
