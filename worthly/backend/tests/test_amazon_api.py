# pyright: reportPrivateUsage=false
import os
import sys
from pathlib import Path
from typing import Any

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

import amazon_api


def empty_search(*args: Any, **kwargs: Any) -> dict[str, Any]:
    return {"items": [], "total": 0}


@pytest.fixture(autouse=True)
def reset_amazon_state(monkeypatch: pytest.MonkeyPatch):
    amazon_api.clear_caches()
    monkeypatch.delenv("AMAZON_CREDENTIAL_ID", raising=False)
    monkeypatch.delenv("AMAZON_CREDENTIAL_SECRET", raising=False)
    monkeypatch.setenv("AMAZON_CREDENTIAL_VERSION", "3.1")
    monkeypatch.setenv("AMAZON_PARTNER_TAG", "benoj07-20")
    yield
    amazon_api.clear_caches()


def test_configuration_status_does_not_expose_credentials(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AMAZON_CREDENTIAL_ID", "client-id")
    monkeypatch.setenv("AMAZON_CREDENTIAL_SECRET", "secret-value")
    status = amazon_api.configuration_status()
    assert status == {
        "configured": True,
        "credential_version": "3.1",
        "marketplace": "www.amazon.ca",
        "partner_tag_configured": True,
    }
    assert "secret-value" not in repr(status)


def test_missing_credentials_fail_closed():
    with pytest.raises(amazon_api.AmazonApiError) as error:
        amazon_api.get_access_token()
    assert error.value.status_code == 503


def test_search_uses_cached_token_and_normalizes_amazon_items(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AMAZON_CREDENTIAL_ID", "client-id")
    monkeypatch.setenv("AMAZON_CREDENTIAL_SECRET", "client-secret")
    calls: list[Any] = []

    def fake_request(
        url: str, headers: dict[str, str], body: bytes, **kwargs: Any
    ) -> dict[str, Any]:
        import json

        payload = json.loads(body)
        calls.append((url, headers, payload))
        if url == amazon_api.AMAZON_TOKEN_URL:
            return {"access_token": "test-token", "expires_in": 3600}
        return {
            "searchResult": {
                "totalResultCount": 27,
                "items": [
                    {
                        "asin": "B012345678",
                        "detailPageURL": "https://www.amazon.ca/dp/B012345678?tag=benoj07-20",
                        "images": {
                            "primary": {"large": {"url": "https://images.example/image.jpg"}}
                        },
                        "itemInfo": {"title": {"displayValue": "Example Product"}},
                        "offersV2": {
                            "listings": [
                                {
                                    "isBuyBoxWinner": True,
                                    "availability": {"type": "IN_STOCK"},
                                    "condition": {"value": "New"},
                                    "merchantInfo": {"name": "Amazon.ca"},
                                    "price": {"money": {"amount": 49.99, "currency": "CAD"}},
                                }
                            ]
                        },
                    }
                ],
            }
        }

    monkeypatch.setattr(amazon_api, "_request_json", fake_request)
    result = amazon_api.search_items("  Example   Product ", limit=10, offset=0)
    assert result["total"] == 27
    assert result["items"][0] == {
        "item_id": "B012345678",
        "asin": "B012345678",
        "title": "Example Product",
        "price": "49.99",
        "currency": "CAD",
        "image_url": "https://images.example/image.jpg",
        "item_url": "https://www.amazon.ca/dp/B012345678?tag=benoj07-20",
        "affiliate_url": "https://www.amazon.ca/dp/B012345678?tag=benoj07-20",
        "condition": "New",
        "seller": "Amazon.ca",
        "availability": "IN_STOCK",
        "in_stock": True,
        "shipping_cost": None,
        "item_location": "CA",
    }
    api_call = next(call for call in calls if call[0].endswith("/searchItems"))
    assert api_call[1]["Authorization"] == "Bearer test-token"
    assert api_call[1]["x-marketplace"] == "www.amazon.ca"
    assert api_call[2]["marketplace"] == "www.amazon.ca"
    assert api_call[2]["partnerTag"] == "benoj07-20"
    assert api_call[2]["currencyOfPreference"] == "CAD"


def test_search_falls_back_to_tagged_canadian_product_url(monkeypatch: pytest.MonkeyPatch):
    item = {"asin": "B012345678", "itemInfo": {"title": {"displayValue": "Example"}}}
    normalized = amazon_api._normalise_item(item, "benoj07-20")
    assert normalized is not None
    url = normalized["item_url"]
    assert url is not None
    assert url == "https://www.amazon.ca/dp/B012345678?tag=benoj07-20&linkCode=ogi"


def test_search_rejects_invalid_page_and_sort():
    with pytest.raises(amazon_api.AmazonApiError):
        amazon_api.search_items("laptop", limit=20)
    with pytest.raises(amazon_api.AmazonApiError):
        amazon_api.search_items("laptop", sort="unsupported")


def test_public_search_caches_normalized_queries(monkeypatch: pytest.MonkeyPatch):
    calls: list[Any] = []

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        calls.append((query, kwargs))
        return {"items": [], "total": 0}

    monkeypatch.setattr(amazon_api, "search_items", fake_search)
    first = amazon_api.search_public_items("  RTX   5070 ", client_key="client")
    second = amazon_api.search_public_items("rtx 5070", client_key="client")
    assert first == second
    assert len(calls) == 1


def test_public_search_rate_limits_each_client(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(amazon_api, "search_items", empty_search)
    for index in range(amazon_api.SEARCH_MAX_REQUESTS):
        amazon_api.search_public_items(f"product {index}", client_key="client")
    with pytest.raises(amazon_api.AmazonApiError) as error:
        amazon_api.search_public_items("another product", client_key="client")
    assert error.value.status_code == 429


@pytest.mark.parametrize(
    ("stage", "expected"),
    [
        ("oauth", "Amazon OAuth rejected the Credential ID/Secret"),
        ("catalog", "Amazon OAuth succeeded, but the Creators API denied"),
    ],
)
def test_auth_failures_identify_the_rejected_stage(
    monkeypatch: pytest.MonkeyPatch, stage: str, expected: str
):
    from email.message import Message
    from urllib.error import HTTPError

    def reject_request(*args: Any, **kwargs: Any) -> None:
        headers = Message()
        raise HTTPError("https://api.amazon.com", 403, "Forbidden", headers, None)

    monkeypatch.setattr(amazon_api, "urlopen", reject_request)
    with pytest.raises(amazon_api.AmazonApiError) as error:
        amazon_api._request_json("https://api.amazon.com", {}, b"{}", stage=stage)
    assert expected in str(error.value)
    assert error.value.status_code == 503
    assert "secret-value" not in str(error.value)


@pytest.mark.parametrize(
    ("stage", "status", "payload", "expected"),
    [
        ("oauth", 400, {"error": "invalid_client"}, "invalid_client"),
        (
            "catalog",
            400,
            {"type": "ValidationException", "reason": "InvalidAssociate"},
            "not linked",
        ),
        (
            "catalog",
            400,
            {"type": "ValidationException", "reason": "InvalidPartnerTag"},
            "rejected Partner Tag",
        ),
        (
            "catalog",
            403,
            {"type": "AccessDeniedException", "reason": "AssociateNotEligible"},
            "10 qualified sales",
        ),
        (
            "catalog",
            403,
            {"type": "AccessDeniedException", "reason": "AuthorizationFailed"},
            "denied Creators API access",
        ),
    ],
)
def test_amazon_error_codes_are_translated_to_safe_actionable_messages(
    monkeypatch: pytest.MonkeyPatch,
    stage: str,
    status: int,
    payload: dict[str, Any],
    expected: str,
):
    import json
    from email.message import Message
    from io import BytesIO
    from urllib.error import HTTPError

    def reject_request(*args: Any, **kwargs: Any) -> None:
        raise HTTPError(
            "https://api.amazon.com",
            status,
            "Rejected",
            Message(),
            BytesIO(json.dumps(payload).encode("utf-8")),
        )

    monkeypatch.setattr(amazon_api, "urlopen", reject_request)
    with pytest.raises(amazon_api.AmazonApiError) as error:
        amazon_api._request_json("https://api.amazon.com", {}, b"{}", stage=stage)
    assert expected.casefold() in str(error.value).casefold()
    assert error.value.status_code == 503
    assert "client-secret" not in str(error.value)


def test_public_search_rate_limit_state_is_bounded_and_expires_inactive_clients(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(amazon_api, "SEARCH_MAX_CLIENTS", 2)
    monkeypatch.setattr(amazon_api, "search_items", empty_search)
    clock = [100.0]
    monkeypatch.setattr(amazon_api.time, "monotonic", lambda: clock[0])

    amazon_api.search_public_items("first product", client_key="client-1")
    amazon_api.search_public_items("second product", client_key="client-2")
    amazon_api.search_public_items("third product", client_key="client-3")
    assert len(amazon_api._search_requests) == 2
    assert "client-1" not in amazon_api._search_requests

    clock[0] += amazon_api.SEARCH_WINDOW_SECONDS + 1
    amazon_api.search_public_items("fourth product", client_key="client-4")
    assert set(amazon_api._search_requests) == {"client-4"}


def test_public_search_deduplicates_concurrent_identical_requests(monkeypatch: pytest.MonkeyPatch):
    import threading
    from concurrent.futures import ThreadPoolExecutor

    started = threading.Event()
    release = threading.Event()
    calls: list[Any] = []

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(query)
        started.set()
        assert release.wait(timeout=10)
        return {"items": [{"title": "Shared result"}], "total": 1}

    monkeypatch.setattr(amazon_api, "search_items", fake_search)
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [
            pool.submit(amazon_api.search_public_items, "same product", f"client-{index}")
            for index in range(8)
        ]
        assert started.wait(timeout=10)
        release.set()
        results = [future.result(timeout=15) for future in futures]

    assert len(calls) == 1
    assert all(result == results[0] for result in results)
    assert amazon_api._search_inflight == {}


def test_public_search_shares_failure_and_allows_retry(monkeypatch: pytest.MonkeyPatch):
    import threading
    from concurrent.futures import ThreadPoolExecutor

    started = threading.Event()
    release = threading.Event()
    calls: list[Any] = []

    def flaky_search(query: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(query)
        if len(calls) == 1:
            started.set()
            assert release.wait(timeout=10)
            raise amazon_api.AmazonApiError("temporary upstream failure", 503)
        return {"items": [], "total": 0}

    monkeypatch.setattr(amazon_api, "search_items", flaky_search)
    with ThreadPoolExecutor(max_workers=2) as pool:
        leader = pool.submit(amazon_api.search_public_items, "retry product", "client-a")
        assert started.wait(timeout=10)
        waiter = pool.submit(amazon_api.search_public_items, "retry product", "client-b")
        import time

        deadline = time.monotonic() + 2
        while "client-b" not in amazon_api._search_requests and time.monotonic() < deadline:
            time.sleep(0.005)
        assert "client-b" in amazon_api._search_requests
        release.set()
        for future in (leader, waiter):
            with pytest.raises(amazon_api.AmazonApiError, match="temporary upstream failure"):
                future.result(timeout=15)

    assert amazon_api._search_inflight == {}
    assert amazon_api.search_public_items("retry product", "client-c") == {"items": [], "total": 0}
    assert len(calls) == 2


@pytest.mark.parametrize(
    "detail_url",
    [
        "https://attacker.example/dp/B012345678?tag=benoj07-20",
        "https://attacker@www.amazon.ca/dp/B012345678?tag=benoj07-20",
        "https://www.amazon.ca:invalid/dp/B012345678?tag=benoj07-20",
        "https://www.amazon.ca\\\\@attacker.example/dp/B012345678?tag=benoj07-20",
        "http://www.amazon.ca/dp/B012345678?tag=benoj07-20",
    ],
)
def test_product_url_rejects_untrusted_or_malformed_amazon_detail_links(detail_url: str):
    item = {"asin": "B012345678", "detailPageURL": detail_url}

    assert amazon_api._amazon_product_url(item, "B012345678", "benoj07-20") == (
        "https://www.amazon.ca/dp/B012345678?tag=benoj07-20&linkCode=ogi"
    )


def test_product_url_preserves_valid_tagged_amazon_ca_link():
    url = "https://www.amazon.ca/dp/B012345678?tag=benoj07-20"
    item = {"asin": "B012345678", "detailPageURL": url}

    assert amazon_api._amazon_product_url(item, "B012345678", "benoj07-20") == url


@pytest.mark.parametrize(
    "image_url",
    [
        "http://images.example/image.jpg",
        "javascript:alert(1)",
        "//images.example/image.jpg",
        "https://user:password@images.example/image.jpg",
        "https://images.example:invalid/image.jpg",
        "https://images.example\\\\@attacker.example/image.jpg",
        "https://images.example/image path.jpg",
    ],
)
def test_amazon_item_normalization_rejects_unsafe_image_urls(image_url: str):
    item = {
        "asin": "B012345678",
        "itemInfo": {"title": {"displayValue": "Example"}},
        "images": {"primary": {"large": {"url": image_url}}},
    }

    normalized = amazon_api._normalise_item(item, "benoj07-20")
    assert normalized is not None
    assert normalized["image_url"] is None


def test_amazon_item_normalization_accepts_https_image_urls():
    item = {
        "asin": "B012345678",
        "itemInfo": {"title": {"displayValue": "Example"}},
        "images": {"primary": {"large": {"url": "https://images.example/image.jpg"}}},
    }

    normalized = amazon_api._normalise_item(item, "benoj07-20")
    assert normalized is not None
    image_url = normalized["image_url"]
    assert image_url is not None
    assert image_url == "https://images.example/image.jpg"


@pytest.mark.parametrize(
    "url",
    [
        "file:///etc/passwd",
        "http://creatorsapi.amazon/v1/search",
        "https://attacker.example/v1/search",
        "https://api.amazon.com:444/auth/o2/token",
    ],
)
def test_request_rejects_non_provider_urls(url: str) -> None:
    with pytest.raises(amazon_api.AmazonApiError):
        amazon_api._request_json(url, {}, b"", stage="search")


def test_display_value_rejects_missing_and_blank_values():
    assert amazon_api._display_value(None) is None
    assert amazon_api._display_value({"displayValue": "  "}) is None
    assert amazon_api._display_value({"displayValue": "  Example  "}) == "Example"
    assert amazon_api._display_value("Example") is None


@pytest.mark.parametrize(
    "item",
    [
        {},
        {"asin": "short", "itemInfo": {"title": {"displayValue": "Example"}}},
        {"asin": "B012345678", "itemInfo": {"title": {"displayValue": "  "}}},
    ],
)
def test_amazon_item_normalization_skips_invalid_identity_or_title(item: dict[str, Any]):
    assert amazon_api._normalise_item(item, "benoj07-20") is None


def test_amazon_item_normalization_uses_image_fallback_and_safe_defaults():
    item = {
        "asin": "B012345678",
        "itemInfo": {"title": {"displayValue": "Example"}},
        "images": {
            "primary": {
                "medium": {"url": "https://images.example/medium.jpg"},
            }
        },
        "offersV2": {
            "listings": [
                {
                    "price": {"money": {"amount": "-1", "currency": 42}},
                    "availability": {"type": "OUT_OF_STOCK"},
                    "condition": {"value": 123},
                    "merchantInfo": {"name": 456},
                }
            ]
        },
    }
    normalized = amazon_api._normalise_item(item, "benoj07-20")
    assert normalized is not None
    assert normalized["image_url"] == "https://images.example/medium.jpg"
    assert normalized["price"] is None
    assert normalized["currency"] == "CAD"
    assert normalized["condition"] == "New"
    assert normalized["seller"] is None
    assert normalized["availability"] == "OUT_OF_STOCK"
    assert normalized["in_stock"] is False


def test_amazon_product_url_replaces_valid_host_link_with_wrong_partner_tag():
    item = {
        "detailPageURL": "https://www.amazon.ca/dp/B012345678?tag=someone-20",
    }
    assert amazon_api._amazon_product_url(item, "B012345678", "benoj07-20") == (
        "https://www.amazon.ca/dp/B012345678?tag=benoj07-20&linkCode=ogi"
    )


def test_request_json_returns_decoded_object(monkeypatch: pytest.MonkeyPatch):
    class FakeResponse:
        def __enter__(self) -> "FakeResponse":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def read(self) -> bytes:
            return b'{"access_token":"token"}'

    def fake_urlopen(*args: Any, **kwargs: Any) -> FakeResponse:
        return FakeResponse()

    monkeypatch.setattr(amazon_api, "urlopen", fake_urlopen)
    assert amazon_api._request_json(amazon_api.AMAZON_TOKEN_URL, {}, b"{}", stage="oauth") == {
        "access_token": "token"
    }


def test_request_json_rejects_non_object_and_invalid_json_responses(
    monkeypatch: pytest.MonkeyPatch,
):
    class FakeResponse:
        def __init__(self, body: bytes):
            self.body = body

        def __enter__(self) -> "FakeResponse":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def read(self) -> bytes:
            return self.body

    for body in (b"[]", b"not-json", b"\xff"):

        def fake_urlopen(*args: Any, body: bytes = body, **kwargs: Any) -> FakeResponse:
            return FakeResponse(body)

        monkeypatch.setattr(amazon_api, "urlopen", fake_urlopen)
        with pytest.raises(amazon_api.AmazonApiError, match="unexpected response"):
            amazon_api._request_json(amazon_api.AMAZON_TOKEN_URL, {}, b"{}", stage="oauth")


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (400, "Amazon rejected the request"),
        (429, "rate limit"),
        (500, "temporarily unavailable"),
    ],
)
def test_request_json_translates_unclassified_http_errors(
    monkeypatch: pytest.MonkeyPatch, status: int, expected: str
):
    from email.message import Message
    from io import BytesIO
    from urllib.error import HTTPError

    def reject(*args: Any, **kwargs: Any) -> None:
        raise HTTPError(
            amazon_api.AMAZON_TOKEN_URL,
            status,
            "Rejected",
            Message(),
            BytesIO(b"not-json"),
        )

    monkeypatch.setattr(amazon_api, "urlopen", reject)
    with pytest.raises(amazon_api.AmazonApiError, match=expected):
        amazon_api._request_json(amazon_api.AMAZON_TOKEN_URL, {}, b"{}", stage="other")


@pytest.mark.parametrize("failure", ["url", "timeout"])
def test_request_json_translates_network_failures(monkeypatch: pytest.MonkeyPatch, failure: str):
    from urllib.error import URLError

    def fail(*args: Any, **kwargs: Any) -> None:
        if failure == "url":
            raise URLError("private network detail")
        raise TimeoutError("private timeout detail")

    monkeypatch.setattr(amazon_api, "urlopen", fail)
    with pytest.raises(amazon_api.AmazonApiError, match="Unable to reach Amazon"):
        amazon_api._request_json(amazon_api.AMAZON_TOKEN_URL, {}, b"{}", stage="oauth")


def test_token_rejects_unsupported_credential_version(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AMAZON_CREDENTIAL_ID", "client-id")
    monkeypatch.setenv("AMAZON_CREDENTIAL_SECRET", "client-secret")
    monkeypatch.setenv("AMAZON_CREDENTIAL_VERSION", "2.0")
    with pytest.raises(amazon_api.AmazonApiError, match="version 3.1"):
        amazon_api.get_access_token()


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"access_token": "", "expires_in": 3600},
        {"access_token": "token", "expires_in": "3600"},
    ],
)
def test_token_rejects_invalid_oauth_payload(
    monkeypatch: pytest.MonkeyPatch, payload: dict[str, Any]
):
    monkeypatch.setenv("AMAZON_CREDENTIAL_ID", "client-id")
    monkeypatch.setenv("AMAZON_CREDENTIAL_SECRET", "client-secret")

    def fake_request(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return payload

    monkeypatch.setattr(amazon_api, "_request_json", fake_request)
    with pytest.raises(amazon_api.AmazonApiError, match="invalid access token"):
        amazon_api.get_access_token()


def test_search_rejects_missing_partner_tag_and_invalid_query(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AMAZON_PARTNER_TAG", "")
    with pytest.raises(amazon_api.AmazonApiError, match="Partner Tag"):
        amazon_api.search_items("laptop")

    monkeypatch.setenv("AMAZON_PARTNER_TAG", "benoj07-20")
    with pytest.raises(amazon_api.AmazonApiError, match="between 2 and 100"):
        amazon_api.search_items(" ")
    with pytest.raises(amazon_api.AmazonApiError, match="between 2 and 100"):
        amazon_api.search_items("x")


def test_public_search_expires_cached_results(monkeypatch: pytest.MonkeyPatch):
    calls: list[str] = []
    clock = [100.0]

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(query)
        return {"items": [], "total": len(calls)}

    monkeypatch.setattr(amazon_api, "search_items", fake_search)
    monkeypatch.setattr(amazon_api.time, "monotonic", lambda: clock[0])
    first = amazon_api.search_public_items("laptop", client_key="client-a")
    clock[0] += amazon_api.SEARCH_CACHE_TTL_SECONDS + 1
    second = amazon_api.search_public_items("laptop", client_key="client-b")

    assert first["total"] == 1
    assert second["total"] == 2
    assert calls == ["laptop", "laptop"]
    assert len(amazon_api._search_cache) == 1


def test_search_quota_discards_expired_timestamps_without_global_cleanup(
    monkeypatch: pytest.MonkeyPatch,
):
    from collections import deque

    amazon_api.clear_caches()
    clock = [100.0]
    monkeypatch.setattr(amazon_api.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(amazon_api, "search_items", empty_search)
    amazon_api._last_search_request_cleanup = clock[0]
    amazon_api._search_requests["client"] = deque([30.0, 95.0])

    result = amazon_api.search_public_items("laptop", client_key="client")

    assert result["items"] == []
    assert list(amazon_api._search_requests["client"]) == [95.0, 100.0]


def test_amazon_api_rejects_malformed_url_port():
    with pytest.raises(amazon_api.AmazonApiError, match="URL is invalid"):
        amazon_api._request_json(
            "https://api.amazon.com:invalid/auth/o2/token", {}, b"{}", stage="oauth"
        )


def test_oauth_http_401_uses_safe_credential_guidance(monkeypatch: pytest.MonkeyPatch):
    from email.message import Message
    from urllib.error import HTTPError

    def reject(*args: Any, **kwargs: Any) -> None:
        raise HTTPError(
            amazon_api.AMAZON_TOKEN_URL,
            401,
            "Unauthorized",
            Message(),
            None,
        )

    monkeypatch.setattr(amazon_api, "urlopen", reject)
    with pytest.raises(amazon_api.AmazonApiError) as error:
        amazon_api._request_json(amazon_api.AMAZON_TOKEN_URL, {}, b"{}", stage="oauth")
    assert "Credential ID/Secret" in str(error.value)
    assert "Unauthorized" not in str(error.value)


def test_catalog_http_400_includes_only_safe_string_reason(monkeypatch: pytest.MonkeyPatch):
    import json
    from email.message import Message
    from io import BytesIO
    from urllib.error import HTTPError

    def reject(*args: Any, **kwargs: Any) -> None:
        raise HTTPError(
            amazon_api.AMAZON_API_BASE,
            400,
            "Bad Request",
            Message(),
            BytesIO(json.dumps({"reason": "InvalidParameter"}).encode("utf-8")),
        )

    monkeypatch.setattr(amazon_api, "urlopen", reject)
    with pytest.raises(amazon_api.AmazonApiError) as error:
        amazon_api._request_json(amazon_api.AMAZON_API_BASE, {}, b"{}", stage="catalog")
    assert "Amazon reason: InvalidParameter" in str(error.value)


def test_access_token_returns_unexpired_cache_without_request(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AMAZON_CREDENTIAL_ID", "client-id")
    monkeypatch.setenv("AMAZON_CREDENTIAL_SECRET", "client-secret")
    monkeypatch.setenv("AMAZON_CREDENTIAL_VERSION", "3.1")
    monkeypatch.setattr(amazon_api, "_cached_token", "cached-token")
    monkeypatch.setattr(amazon_api, "_token_expires_at", amazon_api.time.monotonic() + 3600)

    def unexpected_request(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise AssertionError("A cached token should not trigger an OAuth request")

    monkeypatch.setattr(amazon_api, "_request_json", unexpected_request)
    assert amazon_api.get_access_token() == "cached-token"


def test_access_token_rechecks_cache_after_acquiring_lock(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AMAZON_CREDENTIAL_ID", "client-id")
    monkeypatch.setenv("AMAZON_CREDENTIAL_SECRET", "client-secret")
    monkeypatch.setenv("AMAZON_CREDENTIAL_VERSION", "3.1")

    class TokenRaceLock:
        def __enter__(self) -> "TokenRaceLock":
            amazon_api._cached_token = "token-refreshed-by-another-thread"
            amazon_api._token_expires_at = amazon_api.time.monotonic() + 3600
            return self

        def __exit__(self, *args: object) -> None:
            return None

    monkeypatch.setattr(amazon_api, "_cached_token", None)
    monkeypatch.setattr(amazon_api, "_token_expires_at", 0.0)
    monkeypatch.setattr(amazon_api, "_token_lock", TokenRaceLock())

    def unexpected_request(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise AssertionError("The lock-protected cache recheck should avoid a duplicate request")

    monkeypatch.setattr(amazon_api, "_request_json", unexpected_request)
    assert amazon_api.get_access_token() == "token-refreshed-by-another-thread"


def test_amazon_item_normalization_handles_unparseable_price():
    item = {
        "asin": "B012345678",
        "itemInfo": {"title": {"displayValue": "Example"}},
        "offersV2": {
            "listings": [{"price": {"money": {"amount": "not-a-decimal", "currency": "CAD"}}}]
        },
    }
    normalized = amazon_api._normalise_item(item, "benoj07-20")
    assert normalized is not None
    assert normalized["price"] is None


@pytest.mark.parametrize(
    ("query", "kwargs", "message"),
    [
        (" ", {}, "between 2 and 100"),
        ("x", {}, "between 2 and 100"),
        ("x" * 101, {}, "between 2 and 100"),
        ("laptop", {"limit": 0}, "pages of up to 10"),
        ("laptop", {"limit": 11}, "pages of up to 10"),
        ("laptop", {"offset": -1}, "pages of up to 10"),
        ("laptop", {"offset": 11}, "pages of up to 10"),
        ("laptop", {"limit": 3, "offset": 2}, "pages of up to 10"),
        ("laptop", {"sort": "unsupported"}, "Unsupported Amazon sort order"),
    ],
)
def test_public_search_rejects_invalid_query_page_and_sort(
    query: str, kwargs: dict[str, Any], message: str
):
    with pytest.raises(amazon_api.AmazonApiError, match=message):
        amazon_api.search_public_items(query, client_key="invalid-input-client", **kwargs)


def test_public_search_evicts_oldest_cache_entry_when_capacity_is_exceeded(
    monkeypatch: pytest.MonkeyPatch,
):
    amazon_api.clear_caches()
    monkeypatch.setattr(amazon_api, "search_items", empty_search)

    for index in range(201):
        amazon_api.search_public_items(f"product {index}", client_key=f"client-{index}")

    assert len(amazon_api._search_cache) == 200
    assert "product 0:10:0:bestMatch" not in amazon_api._search_cache
    assert "product 200:10:0:bestMatch" in amazon_api._search_cache


def test_search_inflight_cleanup_preserves_a_replaced_future(monkeypatch: pytest.MonkeyPatch):
    from concurrent.futures import Future

    amazon_api.clear_caches()
    replacement: Future[dict[str, Any]] = Future()

    def replace_inflight(query: str, **kwargs: Any) -> dict[str, Any]:
        cache_key = f"{query}:10:0:bestMatch"
        amazon_api._search_inflight[cache_key] = replacement
        return {"items": [], "total": 0}

    monkeypatch.setattr(amazon_api, "search_items", replace_inflight)
    result = amazon_api.search_public_items("race condition", client_key="race-client")

    assert result == {"items": [], "total": 0}
    assert amazon_api._search_inflight["race condition:10:0:bestMatch"] is replacement
    amazon_api._search_inflight.pop("race condition:10:0:bestMatch", None)
    amazon_api.clear_caches()


def test_oauth_http_403_uses_oauth_specific_safe_guidance(monkeypatch: pytest.MonkeyPatch):
    from email.message import Message
    from io import BytesIO
    from urllib.error import HTTPError

    def reject(*args: Any, **kwargs: Any) -> None:
        raise HTTPError(
            amazon_api.AMAZON_TOKEN_URL,
            403,
            "Forbidden",
            Message(),
            BytesIO(b'{"reason":"InvalidClient"}'),
        )

    monkeypatch.setattr(amazon_api, "urlopen", reject)
    with pytest.raises(amazon_api.AmazonApiError) as error:
        amazon_api._request_json(amazon_api.AMAZON_TOKEN_URL, {}, b"{}", stage="catalog")

    assert "Creators API denied the catalogue request" in str(error.value)
    assert "InvalidClient" in str(error.value)


def test_public_search_removes_completed_inflight_future(monkeypatch: pytest.MonkeyPatch):
    amazon_api.clear_caches()
    monkeypatch.setattr(amazon_api, "search_items", empty_search)

    result = amazon_api.search_public_items("completed request", client_key="cleanup-client")

    assert result == {"items": [], "total": 0}
    assert amazon_api._search_inflight == {}
