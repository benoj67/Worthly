"""Small, server-side eBay Browse API client for Worthly.

Only application credentials are used. Secrets and short-lived OAuth tokens never
leave the backend, and the token is reused until shortly before expiry.
"""

from __future__ import annotations

import base64
import json
import os
import threading
import time
from collections import deque
from concurrent.futures import Future
from decimal import Decimal, InvalidOperation
from typing import Any, cast
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import Request, urlopen

from identifier_utils import has_valid_gtin_check_digit, normalize_identifier

EBAY_API_BASE = "https://api.ebay.com"
EBAY_TOKEN_URL = f"{EBAY_API_BASE}/identity/v1/oauth2/token"
EBAY_BROWSE_URL = f"{EBAY_API_BASE}/buy/browse/v1/item_summary/search"
EBAY_SCOPE = "https://api.ebay.com/oauth/api_scope"
TOKEN_REFRESH_MARGIN_SECONDS = 60
REQUEST_TIMEOUT_SECONDS = 15


class EbayApiError(Exception):
    """Safe-to-display eBay integration error."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


_token_lock = threading.Lock()
_cached_token: str | None = None
_token_expires_at = 0.0

# Public shopper searches are cached briefly and capped per client to protect
# eBay's upstream quota. This process-local guard is suitable for the current
# single-instance Render deployment; move it to shared storage if scaled out.
_PUBLIC_SEARCH_CACHE_TTL_SECONDS = 60
_PUBLIC_SEARCH_WINDOW_SECONDS = 60
_PUBLIC_SEARCH_MAX_REQUESTS = 20
_PUBLIC_SEARCH_MAX_CLIENTS = 4096
_public_search_lock = threading.Lock()
_public_search_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_public_search_inflight: dict[str, Future[dict[str, Any]]] = {}
_public_search_requests: dict[str, deque[float]] = {}
_last_public_search_request_cleanup = 0.0


def _consume_public_search_quota(client_key: str, now: float) -> None:
    """Apply a bounded per-client quota without retaining inactive client keys."""
    global _last_public_search_request_cleanup

    if now - _last_public_search_request_cleanup >= _PUBLIC_SEARCH_WINDOW_SECONDS:
        expired = [
            key
            for key, timestamps in _public_search_requests.items()
            if not timestamps or now - timestamps[-1] >= _PUBLIC_SEARCH_WINDOW_SECONDS
        ]
        for key in expired:
            _public_search_requests.pop(key, None)
        _last_public_search_request_cleanup = now

    requests: deque[float] | None = _public_search_requests.get(client_key)
    if requests is None:
        if len(_public_search_requests) >= _PUBLIC_SEARCH_MAX_CLIENTS:
            oldest_key = min(
                _public_search_requests,
                key=lambda key: (
                    _public_search_requests[key][-1] if _public_search_requests[key] else 0.0
                ),
            )
            _public_search_requests.pop(oldest_key, None)
        requests = deque[float]()
        _public_search_requests[client_key] = requests

    while requests and now - requests[0] >= _PUBLIC_SEARCH_WINDOW_SECONDS:
        requests.popleft()
    if len(requests) >= _PUBLIC_SEARCH_MAX_REQUESTS:
        raise EbayApiError(
            "Too many searches. Please wait a minute and try again.", status_code=429
        )
    requests.append(now)


def search_public_items(
    query: str,
    client_key: str,
    limit: int = 20,
    offset: int = 0,
    sort: str = "bestMatch",
    condition: str | None = None,
    buying_option: str | None = None,
    item_location: str | None = None,
    min_price: str | None = None,
    max_price: str | None = None,
    free_shipping: bool = False,
) -> dict[str, Any]:
    """Search eBay with validated marketplace filters, caching, and rate limits."""
    normalized_query = " ".join(query.casefold().split())
    if len(normalized_query) < 2 or len(normalized_query) > 80:
        raise EbayApiError("Search must be between 2 and 80 characters.", status_code=400)
    if not 1 <= limit <= 50 or not 0 <= offset <= 200 or offset % limit:
        raise EbayApiError("Invalid search page. Please refresh and try again.", status_code=400)
    if sort not in {"bestMatch", "price", "newlyListed"}:
        raise EbayApiError("Unsupported sort order.", status_code=400)

    if condition not in {None, "NEW", "USED"}:
        raise EbayApiError("Unsupported condition filter.", status_code=400)
    if buying_option not in {None, "FIXED_PRICE", "AUCTION"}:
        raise EbayApiError("Unsupported buying format.", status_code=400)
    if item_location not in {None, "CA"}:
        raise EbayApiError("Unsupported item location filter.", status_code=400)

    def clean_price(value: str | None) -> str | None:
        if value is None or value == "":
            return None
        try:
            amount = Decimal(value)
        except (InvalidOperation, TypeError):
            raise EbayApiError("Enter a valid price in CAD.", status_code=400) from None
        if not amount.is_finite() or amount < 0 or amount > Decimal("1000000"):
            raise EbayApiError(
                "Price filters must be between $0 and $1,000,000 CAD.", status_code=400
            )
        try:
            return format(amount.quantize(Decimal("0.01")), "f")
        except InvalidOperation:
            raise EbayApiError("Enter a valid price in CAD.", status_code=400) from None

    clean_min = clean_price(min_price)
    clean_max = clean_price(max_price)
    if clean_min is not None and clean_max is not None and Decimal(clean_min) > Decimal(clean_max):
        raise EbayApiError("Minimum price cannot exceed maximum price.", status_code=400)

    compact_query = normalize_identifier(query)
    gtin_query = (
        compact_query
        if compact_query.isdigit() and has_valid_gtin_check_digit(compact_query)
        else None
    )
    search_key = f"gtin:{gtin_query}" if gtin_query else f"query:{normalized_query}"
    filter_key = (
        f"{condition}:{buying_option}:{item_location}:{clean_min}:{clean_max}:{free_shipping}"
    )
    cache_key = f"{search_key}:limit:{limit}:offset:{offset}:sort:{sort}:filters:{filter_key}"

    now = time.monotonic()
    with _public_search_lock:
        _consume_public_search_quota(client_key, now)

        cached = _public_search_cache.get(cache_key)
        if cached and now - cached[0] < _PUBLIC_SEARCH_CACHE_TTL_SECONDS:
            return cached[1]
        if cached:
            _public_search_cache.pop(cache_key, None)
        pending = _public_search_inflight.get(cache_key)
        is_leader = pending is None
        if is_leader:
            pending = Future[dict[str, Any]]()
            _public_search_inflight[cache_key] = pending

    if not is_leader:
        assert pending is not None
        return pending.result()
    assert pending is not None

    filters: list[str] = []
    if condition:
        filters.append(f"conditions:{{{condition}}}")
    if buying_option:
        filters.append(f"buyingOptions:{{{buying_option}}}")
    if item_location:
        filters.append(f"itemLocationCountry:{item_location}")
    if clean_min is not None or clean_max is not None:
        filters.extend([f"price:[{clean_min or ''}..{clean_max or ''}]", "priceCurrency:CAD"])
    if free_shipping:
        filters.append("maxDeliveryCost:0")

    try:
        if gtin_query:
            result = search_items(
                "", limit=limit, offset=offset, gtin=gtin_query, sort=sort, filters=filters
            )
        else:
            result = search_items(
                normalized_query, limit=limit, offset=offset, sort=sort, filters=filters
            )
        with _public_search_lock:
            _public_search_cache[cache_key] = (time.monotonic(), result)
            if len(_public_search_cache) > 200:
                oldest_key = min(_public_search_cache, key=lambda key: _public_search_cache[key][0])
                _public_search_cache.pop(oldest_key, None)
            pending.set_result(result)
        return result
    except BaseException as exc:
        with _public_search_lock:
            pending.set_exception(exc)
        raise
    finally:
        with _public_search_lock:
            if _public_search_inflight.get(cache_key) is pending:
                _public_search_inflight.pop(cache_key, None)


def clear_public_search_cache() -> None:
    """Reset public search cache and rate-limit state for tests."""
    with _public_search_lock:
        _public_search_cache.clear()
        _public_search_requests.clear()
        global _last_public_search_request_cleanup
        _last_public_search_request_cleanup = 0.0


def configuration_status() -> dict[str, bool | str]:
    """Report configuration presence without exposing credential values."""
    return {
        "configured": bool(
            os.getenv("EBAY_CLIENT_ID", "").strip() and os.getenv("EBAY_CLIENT_SECRET", "").strip()
        ),
        "marketplace_id": os.getenv("EBAY_MARKETPLACE_ID", "EBAY_CA").strip() or "EBAY_CA",
        "affiliate_tracking_configured": bool(os.getenv("EBAY_EPN_CAMPAIGN_ID", "").strip()),
    }


def _validate_api_url(url: str) -> None:
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        raise EbayApiError("eBay API URL is invalid.") from None

    if (
        parsed.scheme != "https"
        or parsed.hostname != "api.ebay.com"
        or port not in (None, 443)
        or parsed.username is not None
        or parsed.password is not None
    ):
        raise EbayApiError("eBay API URL is not an approved HTTPS endpoint.")


def _request_json(url: str, headers: dict[str, str], body: bytes | None = None) -> dict[str, Any]:
    _validate_api_url(url)
    request = Request(url, data=body, headers=headers, method="POST" if body is not None else "GET")
    try:
        # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
        with urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
            payload = response.read()
        decoded = json.loads(payload.decode("utf-8"))
        if not isinstance(decoded, dict):
            raise EbayApiError("eBay returned an unexpected response.", status_code=502)
        return cast(dict[str, Any], decoded)
    except HTTPError as exc:
        # Never return or log provider response bodies; they can contain sensitive data.
        if exc.code in (401, 403):
            raise EbayApiError(
                "eBay rejected the credentials or this application's production API access.",
                status_code=502,
            ) from None
        if exc.code == 429:
            raise EbayApiError(
                "eBay rate limit reached. Please try again later.", status_code=503
            ) from None
        if exc.code >= 500:
            raise EbayApiError(
                "eBay is temporarily unavailable. Please try again later.", status_code=503
            ) from None
        raise EbayApiError(
            "eBay rejected the request. Check the search and API configuration.", status_code=502
        ) from None
    except (URLError, TimeoutError):
        raise EbayApiError(
            "Unable to reach eBay right now. Please try again later.", status_code=503
        ) from None
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise EbayApiError("eBay returned an unexpected response.", status_code=502) from None


def get_application_token() -> str:
    """Mint and cache a client-credentials application token."""
    global _cached_token, _token_expires_at

    client_id = os.getenv("EBAY_CLIENT_ID", "").strip()
    client_secret = os.getenv("EBAY_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        raise EbayApiError(
            "eBay API credentials are not configured on the Worthly server.",
            status_code=503,
        )

    now = time.monotonic()
    if _cached_token and now < _token_expires_at - TOKEN_REFRESH_MARGIN_SECONDS:
        return _cached_token

    with _token_lock:
        now = time.monotonic()
        if _cached_token and now < _token_expires_at - TOKEN_REFRESH_MARGIN_SECONDS:
            return _cached_token

        encoded = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode("ascii")
        form = urlencode({"grant_type": "client_credentials", "scope": EBAY_SCOPE}).encode("ascii")
        token_data = _request_json(
            EBAY_TOKEN_URL,
            {
                "Authorization": f"Basic {encoded}",
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
            form,
        )
        token = token_data.get("access_token")
        expires_in = token_data.get("expires_in")
        if not isinstance(token, str) or not token or not isinstance(expires_in, (int, float)):
            raise EbayApiError("eBay returned an invalid application token response.")

        _cached_token = token
        _token_expires_at = time.monotonic() + max(0, float(expires_in))
        return token


def _mapping(value: object) -> dict[str, Any]:
    """Return an upstream JSON object only when the value has the expected shape."""
    return cast(dict[str, Any], value) if isinstance(value, dict) else {}


def _text_value(value: object) -> str | None:
    """Keep malformed provider values out of the public response contract."""
    return value if isinstance(value, str) else None


def _normalise_item(item: dict[str, Any]) -> dict[str, Any]:
    price = _mapping(item.get("price"))
    image = _mapping(item.get("image"))
    seller = _mapping(item.get("seller"))
    raw_shipping_options = item.get("shippingOptions")
    shipping_options: list[object] = (
        cast(list[object], raw_shipping_options)
        if isinstance(raw_shipping_options, list)
        else []
    )
    first_shipping_option: dict[str, Any] = {}
    for option in shipping_options:
        if isinstance(option, dict):
            first_shipping_option = _mapping(option)
            break
    shipping_details = _mapping(first_shipping_option.get("shippingCost"))
    shipping_cost = shipping_details.get("value")

    raw_buying_options = item.get("buyingOptions")
    buying_options: list[str] = (
        [
            option
            for option in cast(list[object], raw_buying_options)
            if isinstance(option, str)
        ]
        if isinstance(raw_buying_options, list)
        else []
    )
    item_location = _mapping(item.get("itemLocation"))

    return {
        "item_id": _text_value(item.get("itemId")),
        "title": _text_value(item.get("title")),
        "price": price.get("value"),
        "currency": _text_value(price.get("currency")),
        "image_url": _text_value(image.get("imageUrl")),
        "item_url": _text_value(item.get("itemAffiliateWebUrl"))
        or _text_value(item.get("itemWebUrl")),
        "affiliate_url": _text_value(item.get("itemAffiliateWebUrl")),
        "condition": _text_value(item.get("condition")),
        "seller": _text_value(seller.get("username")),
        "shipping_cost": shipping_cost,
        "buying_options": buying_options,
        "item_location": _text_value(item_location.get("country")),
        "item_creation_date": _text_value(item.get("itemCreationDate")),
    }


def get_item_gtin(item_id: str) -> str | None:
    """Fetch the verified GTIN attached to one eBay listing, when available."""
    token = get_application_token()
    marketplace = os.getenv("EBAY_MARKETPLACE_ID", "EBAY_CA").strip() or "EBAY_CA"
    url = f"{EBAY_API_BASE}/buy/browse/v1/item/{quote(item_id, safe='')}?fieldgroups=COMPACT"
    result = _request_json(
        url,
        {
            "Authorization": f"Bearer {token}",
            "X-EBAY-C-MARKETPLACE-ID": marketplace,
            "Accept-Language": "en-CA",
            "Accept": "application/json",
        },
    )
    gtin = result.get("gtin")
    if isinstance(gtin, list):
        gtin_values = cast(list[object], gtin)
        gtin = next((value for value in gtin_values if isinstance(value, str)), None)
    return gtin.strip() if isinstance(gtin, str) and gtin.strip() else None


def search_items(
    query: str,
    limit: int = 20,
    offset: int = 0,
    gtin: str | None = None,
    sort: str = "bestMatch",
    filters: list[str] | None = None,
) -> dict[str, Any]:
    """Search listings by keywords or GTIN with optional Browse API field filters."""
    token = get_application_token()
    marketplace = os.getenv("EBAY_MARKETPLACE_ID", "EBAY_CA").strip() or "EBAY_CA"
    if sort not in {"bestMatch", "price", "newlyListed"}:
        raise EbayApiError("Unsupported sort order.", status_code=400)
    search_params = (
        {"gtin": gtin, "limit": limit, "offset": offset}
        if gtin
        else {"q": query, "limit": limit, "offset": offset}
    )
    if sort != "bestMatch":
        search_params["sort"] = sort
    if filters:
        search_params["filter"] = ",".join(filters)
    params = urlencode(search_params)
    headers = {
        "Authorization": f"Bearer {token}",
        "X-EBAY-C-MARKETPLACE-ID": marketplace,
        "Accept-Language": "en-CA",
        "Accept": "application/json",
    }

    campaign_id = os.getenv("EBAY_EPN_CAMPAIGN_ID", "").strip()
    if campaign_id:
        if not campaign_id.isdigit() or len(campaign_id) != 10:
            raise EbayApiError(
                "The eBay Partner Network campaign ID must be 10 digits.", status_code=503
            )
        reference_id = os.getenv("EBAY_EPN_REFERENCE_ID", "worthly").strip()[:256]
        affiliate_context = f"affiliateCampaignId={campaign_id}"
        if reference_id:
            affiliate_context += f",affiliateReferenceId={reference_id}"
        headers["X-EBAY-C-ENDUSERCTX"] = affiliate_context

    payload = _request_json(f"{EBAY_BROWSE_URL}?{params}", headers)
    raw_items = payload.get("itemSummaries")
    items: list[dict[str, Any]] = []
    if isinstance(raw_items, list):
        for item in cast(list[object], raw_items):
            if isinstance(item, dict):
                items.append(_normalise_item(_mapping(item)))
    total = payload.get("total")
    return {
        "marketplace_id": marketplace,
        "total": total if isinstance(total, int) and not isinstance(total, bool) else 0,
        "limit": limit,
        "offset": offset,
        "affiliate_tracking_enabled": bool(campaign_id),
        "items": items,
    }


def clear_token_cache() -> None:
    """Clear cached credentials for tests and controlled credential rotation."""
    global _cached_token, _token_expires_at
    with _token_lock:
        _cached_token = None
        _token_expires_at = 0.0
