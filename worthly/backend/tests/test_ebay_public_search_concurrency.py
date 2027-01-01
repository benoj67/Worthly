# pyright: reportPrivateUsage=false
"""Concurrency and quota regression tests for public eBay search."""

import os
import sys
import threading
from concurrent.futures import Future
from pathlib import Path
from typing import Any

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

import ebay_api


@pytest.fixture(autouse=True)
def reset_public_search_state():
    ebay_api.clear_public_search_cache()
    yield
    ebay_api.clear_public_search_cache()


def test_concurrent_identical_searches_share_one_upstream_request(
    monkeypatch: pytest.MonkeyPatch,
):
    upstream_started = threading.Event()
    follower_waiting = threading.Event()
    release_upstream = threading.Event()
    call_lock = threading.Lock()
    calls = 0

    class TrackingFuture(Future[dict[str, Any]]):
        def result(self, timeout: float | None = None) -> dict[str, Any]:
            follower_waiting.set()
            return super().result(timeout)

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        nonlocal calls
        with call_lock:
            calls += 1
        upstream_started.set()
        assert release_upstream.wait(timeout=5)
        return {"items": [{"title": query}], "total": 1}

    monkeypatch.setattr(ebay_api, "Future", TrackingFuture)
    monkeypatch.setattr(ebay_api, "search_items", fake_search)

    results: list[dict[str, Any]] = []
    errors: list[BaseException] = []

    def search(client_key: str) -> None:
        try:
            results.append(ebay_api.search_public_items("wireless keyboard", client_key=client_key))
        except BaseException as exc:
            errors.append(exc)

    leader = threading.Thread(target=search, args=("leader-client",))
    follower = threading.Thread(target=search, args=("follower-client",))
    leader.start()
    assert upstream_started.wait(timeout=5)
    follower.start()
    assert follower_waiting.wait(timeout=5)
    release_upstream.set()
    leader.join(timeout=5)
    follower.join(timeout=5)

    assert not leader.is_alive()
    assert not follower.is_alive()
    assert errors == []
    assert calls == 1
    assert len(results) == 2
    assert results[0] == results[1]


def test_failed_upstream_search_clears_inflight_entry_and_allows_retry(
    monkeypatch: pytest.MonkeyPatch,
):
    calls = 0

    def flaky_search(query: str, **kwargs: Any) -> dict[str, Any]:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise ebay_api.EbayApiError("temporary provider failure", status_code=503)
        return {"items": [], "total": 0}

    monkeypatch.setattr(ebay_api, "search_items", flaky_search)

    with pytest.raises(ebay_api.EbayApiError, match="temporary provider failure"):
        ebay_api.search_public_items("wireless keyboard", client_key="retry-client")

    assert ebay_api._public_search_inflight == {}

    result = ebay_api.search_public_items("wireless keyboard", client_key="retry-client")

    assert result == {"items": [], "total": 0}
    assert calls == 2
    assert ebay_api._public_search_inflight == {}


def test_public_search_enforces_and_resets_per_client_quota(
    monkeypatch: pytest.MonkeyPatch,
):
    clock = [100.0]
    calls: list[str] = []

    def fake_search(query: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(query)
        return {"items": [], "total": len(calls)}

    monkeypatch.setattr(ebay_api, "_PUBLIC_SEARCH_MAX_REQUESTS", 2)
    monkeypatch.setattr(ebay_api.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(ebay_api, "search_items", fake_search)

    ebay_api.search_public_items("first laptop", client_key="quota-client")
    ebay_api.search_public_items("second laptop", client_key="quota-client")

    with pytest.raises(ebay_api.EbayApiError, match="Too many searches") as error:
        ebay_api.search_public_items("third laptop", client_key="quota-client")

    assert error.value.status_code == 429
    assert calls == ["first laptop", "second laptop"]

    clock[0] += ebay_api._PUBLIC_SEARCH_WINDOW_SECONDS + 1
    result = ebay_api.search_public_items("third laptop", client_key="quota-client")

    assert result["total"] == 3
    assert calls == ["first laptop", "second laptop", "third laptop"]
