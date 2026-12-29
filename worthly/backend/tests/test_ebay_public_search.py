# pyright: reportPrivateUsage=false
import os
import sys
from pathlib import Path
from typing import Any

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

import ebay_api


def empty_search(*args: Any, **kwargs: Any) -> dict[str, Any]:
    return {"items": [], "total": 0}


@pytest.fixture(autouse=True)
def reset_public_search_state(monkeypatch: pytest.MonkeyPatch):
    ebay_api.clear_token_cache()
    ebay_api.clear_public_search_cache()
    monkeypatch.delenv("EBAY_CLIENT_ID", raising=False)
    monkeypatch.delenv("EBAY_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("EBAY_EPN_CAMPAIGN_ID", raising=False)
    yield
    ebay_api.clear_public_search_cache()


def test_public_search_caches_normalized_queries(
    monkeypatch: pytest.MonkeyPatch,
):
    calls: list[Any] = []

    def fake_search(
        query: str,
        limit: int = 20,
        offset: int = 0,
        sort: str = "bestMatch",
        filters: list[str] | None = None,
    ) -> dict[str, Any]:
        calls.append((query, limit, offset, sort))
        return {"items": [{"title": "Example"}], "total": 1}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    first = ebay_api.search_public_items("  RTX   5070 ", client_key="test-client")
    second = ebay_api.search_public_items("rtx 5070", client_key="test-client")

    assert first == second
    assert calls == [("rtx 5070", 20, 0, "bestMatch")]


def test_public_search_limits_requests_per_client(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(
        ebay_api,
        "search_items",
        empty_search,
    )

    for index in range(ebay_api._PUBLIC_SEARCH_MAX_REQUESTS):
        ebay_api.search_public_items(f"product {index}", client_key="test-client")

    with pytest.raises(ebay_api.EbayApiError) as error:
        ebay_api.search_public_items("another product", client_key="test-client")

    assert error.value.status_code == 429


def test_public_search_uses_exact_gtin_lookup_and_normalizes_separators(
    monkeypatch: pytest.MonkeyPatch,
):
    calls: list[Any] = []

    def fake_search(
        query: str,
        limit: int = 20,
        offset: int = 0,
        gtin: str | None = None,
        sort: str = "bestMatch",
        filters: list[str] | None = None,
    ) -> dict[str, Any]:
        calls.append((query, limit, offset, gtin, sort))
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    ebay_api.search_public_items("012-345-678-905", client_key="test-client")
    ebay_api.search_public_items("012345678905", client_key="test-client")

    assert calls == [("", 20, 0, "012345678905", "bestMatch")]


def test_public_search_keeps_invalid_gtin_like_input_as_keyword_search(
    monkeypatch: pytest.MonkeyPatch,
):
    calls: list[Any] = []

    def fake_search(
        query: str,
        limit: int = 20,
        offset: int = 0,
        sort: str = "bestMatch",
        filters: list[str] | None = None,
    ) -> dict[str, Any]:
        calls.append((query, limit, offset, sort))
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    ebay_api.search_public_items("012345678906", client_key="test-client")

    assert calls == [("012345678906", 20, 0, "bestMatch")]


def test_public_search_supports_pagination_and_caches_each_page(monkeypatch: pytest.MonkeyPatch):
    calls: list[Any] = []

    def fake_search(
        query: str,
        limit: int = 20,
        offset: int = 0,
        gtin: str | None = None,
        sort: str = "bestMatch",
        filters: list[str] | None = None,
    ) -> dict[str, Any]:
        calls.append((query, limit, offset, gtin, sort))
        return {"items": [{"title": f"Result {offset}"}], "total": 45}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    first_page = ebay_api.search_public_items(
        "graphics card",
        client_key="test-client",
        limit=20,
        offset=0,
    )
    second_page = ebay_api.search_public_items(
        "graphics card",
        client_key="test-client",
        limit=20,
        offset=20,
    )
    second_page_cached = ebay_api.search_public_items(
        "graphics card",
        client_key="test-client",
        limit=20,
        offset=20,
    )

    assert first_page["items"][0]["title"] == "Result 0"
    assert second_page == second_page_cached
    assert calls == [
        ("graphics card", 20, 0, None, "bestMatch"),
        ("graphics card", 20, 20, None, "bestMatch"),
    ]


def test_public_search_rejects_invalid_page_boundaries():
    with pytest.raises(ebay_api.EbayApiError) as error:
        ebay_api.search_public_items(
            "graphics card",
            client_key="test-client",
            limit=20,
            offset=10,
        )

    assert error.value.status_code == 400


def test_public_search_keeps_sort_orders_in_separate_cache_entries(monkeypatch: pytest.MonkeyPatch):
    calls: list[Any] = []

    def fake_search(
        query: str,
        limit: int = 20,
        offset: int = 0,
        gtin: str | None = None,
        sort: str = "bestMatch",
        filters: list[str] | None = None,
    ) -> dict[str, Any]:
        calls.append(sort)
        return {"items": [], "total": 0, "sort": sort}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    cheapest = ebay_api.search_public_items(
        "laptop",
        client_key="sort-client",
        sort="price",
    )
    newest = ebay_api.search_public_items(
        "laptop",
        client_key="sort-client",
        sort="newlyListed",
    )
    repeated = ebay_api.search_public_items(
        "laptop",
        client_key="sort-client",
        sort="price",
    )

    assert cheapest["sort"] == repeated["sort"] == "price"
    assert newest["sort"] == "newlyListed"
    assert calls == ["price", "newlyListed"]


def test_public_search_rejects_unsupported_sort_order():
    with pytest.raises(ebay_api.EbayApiError) as error:
        ebay_api.search_public_items(
            "laptop",
            client_key="sort-client",
            sort="highestRated",
        )

    assert error.value.status_code == 400


def test_public_search_rate_limit_state_is_bounded_and_expires_inactive_clients(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(ebay_api, "_PUBLIC_SEARCH_MAX_CLIENTS", 2)
    monkeypatch.setattr(
        ebay_api,
        "search_items",
        empty_search,
    )
    clock = [100.0]
    monkeypatch.setattr(ebay_api.time, "monotonic", lambda: clock[0])

    ebay_api.search_public_items("first product", client_key="client-1")
    ebay_api.search_public_items("second product", client_key="client-2")
    ebay_api.search_public_items("third product", client_key="client-3")
    assert len(ebay_api._public_search_requests) == 2
    assert "client-1" not in ebay_api._public_search_requests

    clock[0] += ebay_api._PUBLIC_SEARCH_WINDOW_SECONDS + 1
    ebay_api.search_public_items("fourth product", client_key="client-4")
    assert set(ebay_api._public_search_requests) == {"client-4"}


def test_public_search_deduplicates_concurrent_identical_requests(monkeypatch: pytest.MonkeyPatch):
    import threading
    from concurrent.futures import ThreadPoolExecutor

    started = threading.Event()
    release = threading.Event()
    calls: list[Any] = []

    def fake_search(
        query: str,
        limit: int = 20,
        offset: int = 0,
        sort: str = "bestMatch",
        filters: list[str] | None = None,
    ) -> dict[str, Any]:
        calls.append(query)
        started.set()
        assert release.wait(timeout=10)
        return {"items": [{"title": "Shared result"}], "total": 1}

    monkeypatch.setattr(ebay_api, "search_items", fake_search)
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [
            pool.submit(ebay_api.search_public_items, "same product", f"client-{index}")
            for index in range(8)
        ]
        assert started.wait(timeout=10)
        release.set()
        results = [future.result(timeout=15) for future in futures]

    assert len(calls) == 1
    assert all(result == results[0] for result in results)
    assert ebay_api._public_search_inflight == {}


def test_public_search_shares_failure_and_allows_retry(monkeypatch: pytest.MonkeyPatch):
    import threading
    from concurrent.futures import ThreadPoolExecutor

    started = threading.Event()
    release = threading.Event()
    calls: list[Any] = []

    def flaky_search(
        query: str,
        limit: int = 20,
        offset: int = 0,
        sort: str = "bestMatch",
        filters: list[str] | None = None,
    ) -> dict[str, Any]:
        calls.append(query)
        if len(calls) == 1:
            started.set()
            assert release.wait(timeout=10)
            raise ebay_api.EbayApiError("temporary upstream failure", status_code=503)
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", flaky_search)
    with ThreadPoolExecutor(max_workers=2) as pool:
        leader = pool.submit(ebay_api.search_public_items, "retry product", "client-a")
        assert started.wait(timeout=10)
        waiter = pool.submit(ebay_api.search_public_items, "retry product", "client-b")
        import time

        deadline = time.monotonic() + 2
        while "client-b" not in ebay_api._public_search_requests and time.monotonic() < deadline:
            time.sleep(0.005)
        assert "client-b" in ebay_api._public_search_requests
        release.set()
        for future in (leader, waiter):
            with pytest.raises(ebay_api.EbayApiError, match="temporary upstream failure"):
                future.result(timeout=15)

    assert ebay_api._public_search_inflight == {}
    assert ebay_api.search_public_items("retry product", "client-c") == {"items": [], "total": 0}
    assert len(calls) == 2


def test_public_search_discards_expired_timestamps_within_active_client(
    monkeypatch: pytest.MonkeyPatch,
):
    from collections import deque

    clock = [100.0]
    monkeypatch.setattr(ebay_api.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(ebay_api, "_last_public_search_request_cleanup", clock[0])
    monkeypatch.setattr(
        ebay_api,
        "_public_search_requests",
        {"client": deque([30.0, 95.0])},
    )
    monkeypatch.setattr(ebay_api, "search_items", empty_search)

    result = ebay_api.search_public_items("laptop", client_key="client")

    assert result["items"] == []
    assert list(ebay_api._public_search_requests["client"]) == [95.0, 100.0]


def test_public_search_evicts_oldest_entry_when_cache_exceeds_capacity(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(ebay_api, "search_items", empty_search)

    for index in range(201):
        ebay_api.search_public_items(f"product {index}", client_key=f"cache-client-{index}")

    assert len(ebay_api._public_search_cache) == 200
    assert not any(key.startswith("query:product 0:") for key in ebay_api._public_search_cache)
    assert any(key.startswith("query:product 200:") for key in ebay_api._public_search_cache)


def test_public_search_cleanup_preserves_replaced_inflight_future(
    monkeypatch: pytest.MonkeyPatch,
):
    from concurrent.futures import Future

    replacement: Future[dict[str, Any]] = Future()

    def replace_pending(query: str, **kwargs: Any) -> dict[str, Any]:
        cache_key = (
            f"query:{query}:limit:20:offset:0:sort:bestMatch:filters:None:None:None:None:None:False"
        )
        ebay_api._public_search_inflight[cache_key] = replacement
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", replace_pending)
    result = ebay_api.search_public_items("race condition", client_key="race-client")

    assert result == {"items": [], "total": 0}
    cache_key = (
        "query:race condition:limit:20:offset:0:sort:bestMatch:"
        "filters:None:None:None:None:None:False"
    )
    assert ebay_api._public_search_inflight[cache_key] is replacement
    ebay_api._public_search_inflight.pop(cache_key, None)
