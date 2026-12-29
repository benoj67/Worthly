"""Server-side Amazon Creators API client for Worthly's Canadian marketplace."""

from __future__ import annotations

import json
import os
import threading
import time
from collections import deque
from concurrent.futures import Future
from decimal import Decimal, InvalidOperation
from typing import Any, cast
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen

AMAZON_API_BASE = "https://creatorsapi.amazon"
AMAZON_TOKEN_URL = "https://api.amazon.com/auth/o2/token"
AMAZON_MARKETPLACE = "www.amazon.ca"
TOKEN_REFRESH_MARGIN_SECONDS = 60
REQUEST_TIMEOUT_SECONDS = 15
SEARCH_CACHE_TTL_SECONDS = 60
SEARCH_WINDOW_SECONDS = 60
SEARCH_MAX_REQUESTS = 20
SEARCH_MAX_CLIENTS = 4096


class AmazonApiError(Exception):
    """Safe-to-display Amazon integration error."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


_token_lock = threading.Lock()
_cached_token: str | None = None
_token_expires_at = 0.0
_search_lock = threading.Lock()
_search_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_search_inflight: dict[str, Future[dict[str, Any]]] = {}
_search_requests: dict[str, deque[float]] = {}
_last_search_request_cleanup = 0.0


def _consume_search_quota(client_key: str, now: float) -> None:
    """Apply a bounded per-client quota without retaining inactive client keys."""
    global _last_search_request_cleanup

    if now - _last_search_request_cleanup >= SEARCH_WINDOW_SECONDS:
        expired = [
            key
            for key, timestamps in _search_requests.items()
            if not timestamps or now - timestamps[-1] >= SEARCH_WINDOW_SECONDS
        ]
        for key in expired:
            _search_requests.pop(key, None)
        _last_search_request_cleanup = now

    requests: deque[float] | None = _search_requests.get(client_key)
    if requests is None:
        if len(_search_requests) >= SEARCH_MAX_CLIENTS:
            oldest_key = min(
                _search_requests,
                key=lambda key: _search_requests[key][-1] if _search_requests[key] else 0.0,
            )
            _search_requests.pop(oldest_key, None)
        requests = deque[float]()
        _search_requests[client_key] = requests

    while requests and now - requests[0] >= SEARCH_WINDOW_SECONDS:
        requests.popleft()
    if len(requests) >= SEARCH_MAX_REQUESTS:
        raise AmazonApiError("Too many Amazon searches. Please wait a minute and try again.", 429)
    requests.append(now)


def _settings() -> tuple[str, str, str, str]:
    credential_id = os.getenv("AMAZON_CREDENTIAL_ID", "").strip()
    credential_secret = os.getenv("AMAZON_CREDENTIAL_SECRET", "").strip()
    version = os.getenv("AMAZON_CREDENTIAL_VERSION", "3.1").strip()
    partner_tag = os.getenv("AMAZON_PARTNER_TAG", "benoj07-20").strip()
    return credential_id, credential_secret, version, partner_tag


def configuration_status() -> dict[str, bool | str]:
    credential_id, credential_secret, version, partner_tag = _settings()
    return {
        "configured": bool(credential_id and credential_secret and version == "3.1"),
        "credential_version": version,
        "marketplace": AMAZON_MARKETPLACE,
        "partner_tag_configured": bool(partner_tag),
    }


def _validate_api_url(url: str) -> None:
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        raise AmazonApiError("Amazon API URL is invalid.") from None

    if (
        parsed.scheme != "https"
        or parsed.hostname not in {"creatorsapi.amazon", "api.amazon.com"}
        or port not in (None, 443)
        or parsed.username is not None
        or parsed.password is not None
    ):
        raise AmazonApiError("Amazon API URL is not an approved HTTPS endpoint.")


def _request_json(url: str, headers: dict[str, str], body: bytes, *, stage: str) -> dict[str, Any]:
    _validate_api_url(url)
    request = Request(  # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
        url, data=body, headers=headers, method="POST"
    )
    try:
        with urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
            payload = response.read()
        decoded = json.loads(payload.decode("utf-8"))
        if not isinstance(decoded, dict):
            raise AmazonApiError("Amazon returned an unexpected response.")
        return cast(dict[str, Any], decoded)
    except HTTPError as exc:
        # Amazon returns structured error codes. Read only the public diagnostic
        # fields so we can distinguish bad credentials, store/tag mapping, and
        # account eligibility without ever logging or returning request secrets.
        try:
            parsed_error = json.loads(exc.read().decode("utf-8"))
            error_payload = (
                cast(dict[str, Any], parsed_error) if isinstance(parsed_error, dict) else {}
            )
        except (AttributeError, UnicodeDecodeError, json.JSONDecodeError):
            error_payload = {}
        reason = error_payload.get("reason")
        oauth_error = error_payload.get("error")

        if stage == "oauth" and exc.code in (400, 401, 403):
            if oauth_error == "invalid_client":
                message = (
                    "Amazon OAuth rejected the Credential ID/Secret pair (invalid_client). "
                    "Confirm both values came from the same active Creators API credential."
                )
            else:
                message = (
                    "Amazon OAuth rejected the Credential ID/Secret pair. Confirm the Credential ID, "
                    "rotated Secret, version 3.1, and Creators API client registration."
                )
            raise AmazonApiError(message, status_code=503) from None

        if stage == "catalog" and reason == "AssociateNotEligible":
            message = (
                "Amazon authenticated Worthly, but the Associates account is not currently "
                "eligible for Creators API catalogue access. Amazon's current documentation "
                "lists 10 qualified sales in the trailing 30 days as the eligibility threshold."
            )
            raise AmazonApiError(message, status_code=503) from None
        if stage == "catalog" and reason == "InvalidAssociate":
            message = (
                "Amazon authenticated Worthly, but this Creators API credential is not linked "
                "to the Amazon.ca Associates store. Check that the credential was registered "
                "under the primary Associates account and is linked to Partner Tag benoj07-20."
            )
            raise AmazonApiError(message, status_code=503) from None
        if stage == "catalog" and reason == "InvalidPartnerTag":
            message = (
                "Amazon authenticated Worthly, but rejected Partner Tag benoj07-20. "
                "Confirm the exact Amazon.ca tracking ID is active and mapped to this credential."
            )
            raise AmazonApiError(message, status_code=503) from None
        if stage == "catalog" and reason == "AuthorizationFailed":
            message = (
                "Amazon authenticated Worthly, but denied Creators API access for Amazon.ca. "
                "Check the application's marketplace access and Associates account permissions."
            )
            raise AmazonApiError(message, status_code=503) from None
        if exc.code in (401, 403):
            if stage == "oauth":
                message = (
                    "Amazon OAuth rejected the Credential ID/Secret. Verify that both values "
                    "belong to the same Creators API credential, that the secret was rotated "
                    "correctly, and that version 3.1 is selected."
                )
            else:
                message = (
                    "Amazon OAuth succeeded, but the Creators API denied the catalogue request. "
                    "Check the Partner Tag mapping and Amazon.ca Creators API eligibility."
                )
            detail = f" (Amazon reason: {reason})" if isinstance(reason, str) else ""
            raise AmazonApiError(message + detail, status_code=503) from None
        if exc.code == 400 and stage == "catalog":
            detail = f" (Amazon reason: {reason})" if isinstance(reason, str) else ""
            raise AmazonApiError(
                "Amazon rejected the catalogue search request. Check the Creators API request parameters."
                + detail,
                status_code=503,
            ) from None
        if exc.code == 429:
            raise AmazonApiError(
                "Amazon's API rate limit was reached. Please try again later.", status_code=503
            ) from None
        if exc.code >= 500:
            raise AmazonApiError(
                "Amazon is temporarily unavailable. Please try again later.", status_code=503
            ) from None
        raise AmazonApiError(
            "Amazon rejected the request. Check the search and API configuration."
        ) from None
    except (URLError, TimeoutError):
        raise AmazonApiError(
            "Unable to reach Amazon right now. Please try again later.", status_code=503
        ) from None
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise AmazonApiError("Amazon returned an unexpected response.") from None


def get_access_token() -> str:
    """Mint and cache an OAuth token until shortly before its expiry."""
    global _cached_token, _token_expires_at
    credential_id, credential_secret, version, _ = _settings()
    if not credential_id or not credential_secret:
        raise AmazonApiError(
            "Amazon Creators API credentials are not configured on the Worthly server.", 503
        )
    if version != "3.1":
        raise AmazonApiError(
            "Worthly currently supports Amazon Creators API credential version 3.1.", 503
        )

    now = time.monotonic()
    if _cached_token and now < _token_expires_at - TOKEN_REFRESH_MARGIN_SECONDS:
        return _cached_token

    with _token_lock:
        now = time.monotonic()
        if _cached_token and now < _token_expires_at - TOKEN_REFRESH_MARGIN_SECONDS:
            return _cached_token
        payload = _request_json(
            AMAZON_TOKEN_URL,
            {"Content-Type": "application/json", "Accept": "application/json"},
            json.dumps(
                {
                    "grant_type": "client_credentials",
                    "client_id": credential_id,
                    "client_secret": credential_secret,
                    "scope": "creatorsapi::default",
                }
            ).encode("utf-8"),
            stage="oauth",
        )
        token = payload.get("access_token")
        expires_in = payload.get("expires_in")
        if not isinstance(token, str) or not token or not isinstance(expires_in, (int, float)):
            raise AmazonApiError("Amazon returned an invalid access token response.")
        _cached_token = token
        _token_expires_at = time.monotonic() + max(0, float(expires_in))
        return token


def _display_value(value: object) -> str | None:
    if isinstance(value, dict):
        candidate = cast(dict[str, Any], value).get("displayValue")
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()
    return None


def _amazon_product_url(item: dict[str, Any], asin: str, partner_tag: str) -> str:
    supplied = item.get("detailPageURL")
    if isinstance(supplied, str):
        try:
            parsed = urlparse(supplied)
            host = (parsed.hostname or "").lower()
            parsed.port  # noqa: B018
        except ValueError:
            parsed = None
            host = ""
        if (
            parsed is not None
            and parsed.scheme.lower() == "https"
            and (host == "amazon.ca" or host.endswith(".amazon.ca"))
            and parsed.username is None
            and parsed.password is None
            and not any(character.isspace() or ord(character) < 32 for character in supplied)
            and chr(92) not in supplied
        ):
            query = parse_qs(parsed.query)
            if query.get("tag", [None])[0] == partner_tag:
                return supplied
    return f"https://www.amazon.ca/dp/{asin}?{urlencode({'tag': partner_tag, 'linkCode': 'ogi'})}"


def _normalise_item(item: dict[str, Any], partner_tag: str) -> dict[str, Any] | None:
    asin = item.get("asin")
    if not isinstance(asin, str) or len(asin) != 10 or not asin.isalnum():
        return None
    item_info = cast(dict[str, Any], item.get("itemInfo") or {})
    title = _display_value(item_info.get("title"))
    if not title:
        return None
    images = cast(dict[str, Any], item.get("images") or {})
    primary = cast(dict[str, Any], images.get("primary") or {})
    image = cast(
        dict[str, Any],
        primary.get("large") or primary.get("medium") or primary.get("small") or {},
    )
    image_url = image.get("url") if isinstance(image, dict) else None
    if isinstance(image_url, str):
        try:
            parsed_image_url = urlparse(image_url)
            parsed_image_url.port  # noqa: B018
            valid_image_url = (
                parsed_image_url.scheme.lower() == "https"
                and bool(parsed_image_url.hostname)
                and parsed_image_url.username is None
                and parsed_image_url.password is None
                and not any(character.isspace() or ord(character) < 32 for character in image_url)
                and chr(92) not in image_url
            )
        except ValueError:
            valid_image_url = False
        if not valid_image_url:
            image_url = None
    offers = cast(dict[str, Any], item.get("offersV2") or {})
    listings = cast(list[dict[str, Any]], offers.get("listings") or [])
    listing: dict[str, Any] = next(
        (
            entry
            for entry in listings
            if isinstance(entry, dict) and (entry.get("isBuyBoxWinner") or entry.get("price"))
        ),
        {},
    )
    price_info = cast(dict[str, Any], listing.get("price") or {})
    money = cast(dict[str, Any], price_info.get("money") or {})
    amount = money.get("amount")
    currency = money.get("currency") or "CAD"
    price = None
    if amount is not None:
        try:
            decimal_price = Decimal(str(amount))
            if decimal_price.is_finite() and decimal_price >= 0:
                price = format(decimal_price, "f")
        except (InvalidOperation, ValueError, TypeError):
            price = None
    availability_info = cast(dict[str, Any], listing.get("availability") or {})
    availability = availability_info.get("type")
    condition_info = cast(dict[str, Any], listing.get("condition") or {})
    condition = condition_info.get("value")
    merchant_info = cast(dict[str, Any], listing.get("merchantInfo") or {})
    seller = merchant_info.get("name")
    return {
        "item_id": asin,
        "asin": asin,
        "title": title,
        "price": price,
        "currency": currency if isinstance(currency, str) else "CAD",
        "image_url": image_url if isinstance(image_url, str) else None,
        "item_url": _amazon_product_url(item, asin, partner_tag),
        "affiliate_url": _amazon_product_url(item, asin, partner_tag),
        "condition": condition if isinstance(condition, str) else "New",
        "seller": seller if isinstance(seller, str) else None,
        "availability": availability if isinstance(availability, str) else None,
        "in_stock": availability == "IN_STOCK",
        "shipping_cost": None,
        "item_location": "CA",
    }


def search_items(
    query: str, limit: int = 10, offset: int = 0, sort: str = "bestMatch"
) -> dict[str, Any]:
    """Search Amazon.ca. Creators API supports up to ten results per request."""
    normalized_query = " ".join(query.casefold().split())
    if len(normalized_query) < 2 or len(normalized_query) > 100:
        raise AmazonApiError("Search must be between 2 and 100 characters.", 400)
    if not 1 <= limit <= 10 or not 0 <= offset <= 90 or offset % limit:
        raise AmazonApiError("Amazon search supports pages of up to 10 results.", 400)
    sort_values = {
        "bestMatch": "Relevance",
        "price": "Price:LowToHigh",
        "newest": "NewestArrivals",
    }
    if sort not in sort_values:
        raise AmazonApiError("Unsupported Amazon sort order.", 400)

    partner_tag = _settings()[3]
    if not partner_tag:
        raise AmazonApiError("Amazon Partner Tag is not configured on the Worthly server.", 503)
    token = get_access_token()
    page = (offset // limit) + 1
    request_payload = {
        "keywords": normalized_query,
        "marketplace": AMAZON_MARKETPLACE,
        "partnerTag": partner_tag,
        "itemCount": limit,
        "itemPage": page,
        "sortBy": sort_values[sort],
        "currencyOfPreference": "CAD",
        "availability": "IncludeOutOfStock",
        "resources": [
            "images.primary.large",
            "images.primary.medium",
            "itemInfo.title",
            "itemInfo.byLineInfo",
            "itemInfo.externalIds",
            "offersV2.listings.availability",
            "offersV2.listings.condition",
            "offersV2.listings.merchantInfo",
            "offersV2.listings.price",
            "offersV2.listings.isBuyBoxWinner",
        ],
    }
    payload = _request_json(
        f"{AMAZON_API_BASE}/catalog/v1/searchItems",
        {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "x-marketplace": AMAZON_MARKETPLACE,
            "Accept": "application/json",
        },
        json.dumps(request_payload).encode("utf-8"),
        stage="catalog",
    )
    result = cast(dict[str, Any], payload.get("searchResult") or {})
    raw_items = cast(list[dict[str, Any]], result.get("items") or [])
    items = [
        normalized
        for item in raw_items
        if (normalized := _normalise_item(item, partner_tag)) is not None
    ]
    return {
        "marketplace": AMAZON_MARKETPLACE,
        "total": result.get("totalResultCount", len(items)),
        "limit": limit,
        "offset": offset,
        "affiliate_tracking_enabled": True,
        "items": items,
    }


def search_public_items(
    query: str, client_key: str, limit: int = 10, offset: int = 0, sort: str = "bestMatch"
) -> dict[str, Any]:
    """Apply bounded public usage and a short cache before calling Amazon."""
    normalized_query = " ".join(query.casefold().split())
    if len(normalized_query) < 2 or len(normalized_query) > 100:
        raise AmazonApiError("Search must be between 2 and 100 characters.", 400)
    if not 1 <= limit <= 10 or not 0 <= offset <= 90 or offset % limit:
        raise AmazonApiError("Amazon search supports pages of up to 10 results.", 400)
    if sort not in {"bestMatch", "price", "newest"}:
        raise AmazonApiError("Unsupported Amazon sort order.", 400)
    cache_key = f"{normalized_query}:{limit}:{offset}:{sort}"
    now = time.monotonic()
    with _search_lock:
        _consume_search_quota(client_key, now)
        cached = _search_cache.get(cache_key)
        if cached and now - cached[0] < SEARCH_CACHE_TTL_SECONDS:
            return cached[1]
        if cached:
            _search_cache.pop(cache_key, None)
        pending = _search_inflight.get(cache_key)
        is_leader = pending is None
        if is_leader:
            pending = Future[dict[str, Any]]()
            _search_inflight[cache_key] = pending

    if not is_leader:
        assert pending is not None
        return pending.result()
    assert pending is not None

    try:
        result = search_items(normalized_query, limit=limit, offset=offset, sort=sort)
        with _search_lock:
            _search_cache[cache_key] = (time.monotonic(), result)
            if len(_search_cache) > 200:
                oldest = min(_search_cache, key=lambda key: _search_cache[key][0])
                _search_cache.pop(oldest, None)
            pending.set_result(result)
        return result
    except BaseException as exc:
        with _search_lock:
            pending.set_exception(exc)
        raise
    finally:
        with _search_lock:
            if _search_inflight.get(cache_key) is pending:
                _search_inflight.pop(cache_key, None)


def clear_caches() -> None:
    global _cached_token, _token_expires_at
    with _token_lock:
        _cached_token = None
        _token_expires_at = 0.0
    with _search_lock:
        _search_cache.clear()
        _search_requests.clear()
        global _last_search_request_cleanup
        _last_search_request_cleanup = 0.0
