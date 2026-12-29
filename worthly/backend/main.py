import gzip
import io
import logging
import os
import secrets
import threading
import time
from collections import deque
from collections.abc import Iterator
from typing import Any
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.orm import Session

import amazon_api
import crud
import ebay_api
import models
import schemas
from database import SessionLocal, engine
from rakuten_feed import parse_product_catalog
from rakuten_import import import_rakuten_catalog

logger = logging.getLogger(__name__)
admin_bearer = HTTPBearer(auto_error=False)

# The public click endpoint must not become an unbounded database-write target.
AFFILIATE_CLICK_WINDOW_SECONDS = 60
AFFILIATE_CLICK_MAX_REQUESTS = 120
AFFILIATE_CLICK_MAX_CLIENTS = 4096
_affiliate_click_lock = threading.Lock()
_affiliate_click_requests: dict[str, deque[float]] = {}
_last_affiliate_click_cleanup = 0.0


def _consume_affiliate_click_quota(client_key: str, now: float | None = None) -> bool:
    """Return whether this client may record a click, keeping state bounded."""
    global _last_affiliate_click_cleanup

    current_time = time.monotonic() if now is None else now
    with _affiliate_click_lock:
        if current_time - _last_affiliate_click_cleanup >= AFFILIATE_CLICK_WINDOW_SECONDS:
            expired = [
                key
                for key, timestamps in _affiliate_click_requests.items()
                if not timestamps or current_time - timestamps[-1] >= AFFILIATE_CLICK_WINDOW_SECONDS
            ]
            for key in expired:
                _affiliate_click_requests.pop(key, None)
            _last_affiliate_click_cleanup = current_time

        requests = _affiliate_click_requests.get(client_key)
        if requests is None:
            if len(_affiliate_click_requests) >= AFFILIATE_CLICK_MAX_CLIENTS:
                oldest_key = min(
                    _affiliate_click_requests,
                    key=lambda key: (
                        _affiliate_click_requests[key][-1]
                        if _affiliate_click_requests[key]
                        else 0.0
                    ),
                )
                _affiliate_click_requests.pop(oldest_key, None)
            requests = deque[float]()
            _affiliate_click_requests[client_key] = requests

        while requests and current_time - requests[0] >= AFFILIATE_CLICK_WINDOW_SECONDS:
            requests.popleft()

        if len(requests) >= AFFILIATE_CLICK_MAX_REQUESTS:
            return False

        requests.append(current_time)
        return True


def require_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(admin_bearer),
):
    expected_token = os.getenv("WORTHLY_ADMIN_TOKEN")

    if not expected_token:
        raise HTTPException(
            status_code=503,
            detail="Admin access is not configured on the server.",
        )

    if credentials is None or not secrets.compare_digest(credentials.credentials, expected_token):
        raise HTTPException(
            status_code=401,
            detail="A valid admin token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return True


app = FastAPI(
    title="Worthly API",
    description="Canadian shopping intelligence API",
    version="0.1.0",
)

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "https://benoj67.github.io",
    "https://worthly.benoj67.workers.dev",
]


def _parse_cors_origins(configured: str | None) -> list[str]:
    """Validate and normalize explicitly configured browser origins."""
    if configured is None or not configured.strip():
        return DEFAULT_CORS_ORIGINS.copy()

    origins: list[str] = []
    for value in configured.split(","):
        candidate = value.strip()
        try:
            parsed = urlsplit(candidate)
            port = parsed.port
        except ValueError:
            raise RuntimeError("WORTHLY_CORS_ORIGINS contains an invalid origin.") from None

        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or port is not None
            and not 1 <= port <= 65535
            or parsed.path not in {"", "/"}
            or parsed.query
            or parsed.fragment
        ):
            raise RuntimeError("WORTHLY_CORS_ORIGINS contains an invalid origin.")

        scheme = parsed.scheme.lower()
        hostname = parsed.hostname
        if hostname is None:
            raise RuntimeError("WORTHLY_CORS_ORIGINS contains an invalid origin.")
        host = f"[{hostname.lower()}]" if ":" in hostname else hostname.lower()
        default_port = 80 if scheme == "http" else 443
        port_suffix = f":{port}" if port is not None and port != default_port else ""
        origin = f"{scheme}://{host}{port_suffix}"
        if origin not in origins:
            origins.append(origin)

    if not origins:
        raise RuntimeError("WORTHLY_CORS_ORIGINS must contain at least one valid origin.")

    return origins


cors_origins = _parse_cors_origins(os.getenv("WORTHLY_CORS_ORIGINS"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@app.get("/api/admin/verify")
def verify_admin(_: bool = Depends(require_admin)) -> dict[str, bool]:
    return {"authorized": True}


@app.get("/api/admin/affiliate-clicks/summary")
def read_affiliate_click_summary(
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> dict[str, Any]:
    """Return aggregate affiliate click metrics for the private admin workspace."""
    return crud.get_affiliate_click_summary(db)


@app.post("/api/affiliate-clicks", status_code=202)
def create_affiliate_click(
    click: schemas.AffiliateClickCreate,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Record an outbound retailer click without storing visitor identifiers."""
    client_key = request.client.host if request.client else "unknown"
    if not _consume_affiliate_click_quota(client_key):
        raise HTTPException(
            status_code=429,
            detail="Too many click events. Please try again shortly.",
            headers={"Retry-After": str(AFFILIATE_CLICK_WINDOW_SECONDS)},
        )

    event = crud.record_affiliate_click(db, click)
    if event is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"accepted": True}


@app.post("/api/products", response_model=schemas.ProductResponse)
def create_product(
    product: schemas.ProductCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> models.Product:
    return crud.create_product(db, product)


@app.get("/api/products", response_model=list[schemas.ProductResponse])
def read_products(
    search: str | None = None,
    category: str | None = None,
    sort_by: str = Query(default="name", pattern="^(name|newest|category)$"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> list[models.Product]:
    return crud.get_products(
        db,
        search,
        limit=limit,
        offset=offset,
        category=category,
        sort_by=sort_by,
    )


@app.get("/api/admin/catalogue-duplicate-candidates")
def read_catalogue_duplicate_candidates(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> dict[str, Any]:
    """Return possible duplicate products for manual admin review."""
    return crud.get_catalogue_duplicate_candidates(db, limit=limit)


@app.get("/api/admin/catalogue-health")
def read_catalogue_health(
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> dict[str, Any]:
    return crud.get_catalogue_health(db)


@app.get("/api/categories", response_model=list[str])
def read_product_categories(db: Session = Depends(get_db)) -> list[str]:
    return crud.get_product_categories(db)


@app.get("/api/products/{product_id}", response_model=schemas.ProductResponse)
def read_product(
    product_id: int,
    db: Session = Depends(get_db),
) -> models.Product:
    product = crud.get_product(db, product_id)

    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")

    return product


@app.get(
    "/api/products/{product_id}/identifiers",
    response_model=list[schemas.ProductIdentifierResponse],
)
def read_product_identifiers(
    product_id: int,
    db: Session = Depends(get_db),
) -> list[models.ProductIdentifier]:
    product = crud.get_product(db, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")

    return crud.get_product_identifiers(db, product_id)


@app.post(
    "/api/products/{product_id}/identifiers",
    response_model=schemas.ProductIdentifierResponse,
    status_code=201,
)
def create_product_identifier(
    product_id: int,
    identifier: schemas.ProductIdentifierCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> models.ProductIdentifier:
    if crud.get_product(db, product_id) is None:
        raise HTTPException(status_code=404, detail="Product not found")

    result = crud.create_product_identifier(db, product_id, identifier)
    if result is None:
        raise HTTPException(
            status_code=409,
            detail="This identifier is already assigned to another product.",
        )

    return result


@app.get("/")
def home():
    return {
        "message": "Welcome to the Worthly API",
        "status": "running",
    }


@app.get("/api/health")
def health():
    return {"status": "healthy"}


@app.get("/api/db-health")
def database_health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {"database": "connected"}

    except Exception:
        logger.exception("Database health check failed")
        return JSONResponse(
            status_code=503,
            content={"database": "disconnected"},
        )


@app.post("/api/retailers", response_model=schemas.RetailerResponse)
def create_retailer(
    retailer: schemas.RetailerCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> models.Retailer:
    return crud.create_retailer(db, retailer)


@app.get("/api/retailers", response_model=list[schemas.RetailerResponse])
def read_retailers(db: Session = Depends(get_db)) -> list[models.Retailer]:
    return crud.get_retailers(db)


@app.post(
    "/api/prices",
    response_model=schemas.ProductPriceResponse,
)
def create_price(
    price: schemas.ProductPriceCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> models.ProductPrice:
    result = crud.create_product_price(db, price)

    if result is None:
        raise HTTPException(
            status_code=404,
            detail="Product or retailer not found",
        )

    return result


@app.get(
    "/api/products/{product_id}/prices",
    response_model=list[schemas.ProductPriceResponse],
)
def read_product_prices(
    product_id: int,
    db: Session = Depends(get_db),
) -> list[models.ProductPrice]:
    product = crud.get_product(db, product_id)

    if not product:
        raise HTTPException(
            status_code=404,
            detail="Product not found",
        )

    return crud.get_product_prices(db, product_id)


@app.get("/api/products/{product_id}/analytics")
def get_product_analytics(product_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    product = crud.get_product(db, product_id)

    if not product:
        raise HTTPException(
            status_code=404,
            detail="Product not found",
        )

    return crud.get_product_price_analytics(db, product_id)


@app.get("/api/products/{product_id}/deal-score")
def get_product_deal_score(
    product_id: int,
    db: Session = Depends(get_db),
) -> dict[str, Any] | None:
    product = crud.get_product(db, product_id)

    if not product:
        raise HTTPException(
            status_code=404,
            detail="Product not found",
        )

    return crud.get_product_deal_score(db, product_id)


@app.get(
    "/api/products/{product_id}/compare",
    response_model=list[schemas.PriceComparisonResponse],
)
def compare_prices(
    product_id: int,
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    product = crud.get_product(db, product_id)

    if not product:
        raise HTTPException(
            status_code=404,
            detail="Product not found",
        )

    results = crud.compare_product_prices(db, product_id)

    return [
        {
            "id": price.id,
            "product_id": price.product_id,
            "retailer_id": price.retailer_id,
            "retailer_name": retailer_name,
            "offer_id": price.offer_id,
            "price": price.price,
            "retail_price": price.retail_price,
            "currency": price.currency,
            "product_url": buy_url or price.product_url,
            "shipping_information": shipping_information,
            "availability": availability,
            "in_stock": price.in_stock,
            "recorded_at": price.recorded_at,
        }
        for price, retailer_name, buy_url, shipping_information, availability in results
    ]


@app.get("/api/admin/ebay/status")
def read_ebay_status(_: bool = Depends(require_admin)) -> dict[str, bool | str]:
    """Report eBay integration configuration without exposing credentials."""
    return ebay_api.configuration_status()


@app.get("/api/admin/ebay/search")
def search_ebay_items(
    q: str = Query(min_length=2, max_length=100),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0, le=200),
    _: bool = Depends(require_admin),
) -> dict[str, Any]:
    """Search live eBay Canada listings for the Worthly admin catalogue workflow."""
    try:
        return ebay_api.search_items(q.strip(), limit=limit, offset=offset)
    except ebay_api.EbayApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/api/admin/ebay/import")
def import_ebay_listing(
    listing: schemas.EbayListingImport,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> dict[str, Any]:
    """Save a selected eBay listing as a Worthly product, offer, and price observation."""
    try:
        # Fetch the listing's catalog GTIN from eBay's authoritative item details.
        # A missing GTIN is fine; title-only matching remains disabled.
        gtin = ebay_api.get_item_gtin(listing.item_id)
        enriched_listing = listing.model_copy(update={"gtin": gtin})
        return crud.import_ebay_listing(db, enriched_listing)
    except ebay_api.EbayApiError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        logger.exception("eBay listing import failed")
        raise HTTPException(status_code=500, detail="Unable to import this eBay listing.") from None


@app.get("/api/ebay/search")
def search_public_ebay_items(
    request: Request,
    q: str = Query(min_length=2, max_length=80),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0, le=200),
    sort: str = Query(default="bestMatch", pattern="^(bestMatch|price|newlyListed)$"),
    condition: str | None = Query(default=None, pattern="^(NEW|USED)$"),
    buying_option: str | None = Query(default=None, pattern="^(FIXED_PRICE|AUCTION)$"),
    item_location: str | None = Query(default=None, pattern="^CA$"),
    min_price: str | None = Query(default=None, max_length=12),
    max_price: str | None = Query(default=None, max_length=12),
    free_shipping: bool = False,
) -> dict[str, Any]:
    """Search eBay Canada for shoppers with bounded, cached upstream usage."""
    client_key = request.client.host if request.client else "unknown"
    try:
        return ebay_api.search_public_items(
            q.strip(),
            client_key=client_key,
            limit=limit,
            offset=offset,
            sort=sort,
            condition=condition,
            buying_option=buying_option,
            item_location=item_location,
            min_price=min_price,
            max_price=max_price,
            free_shipping=free_shipping,
        )
    except ebay_api.EbayApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.get("/api/admin/amazon/status")
def read_amazon_status(_: bool = Depends(require_admin)) -> dict[str, bool | str]:
    """Report Amazon integration configuration without exposing credentials."""
    return amazon_api.configuration_status()


@app.get("/api/marketplace/catalogue-search")
def search_catalogue_marketplace_offers(
    q: str = Query(min_length=2, max_length=100),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=1000),
    sort: str = Query(default="bestMatch", pattern="^(bestMatch|price|newest)$"),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Search the latest in-stock offers imported from connected retailer catalogues."""
    items = crud.search_catalogue_offers(
        db,
        q.strip(),
        limit=limit,
        offset=offset,
        sort_by=sort,
    )
    return {"total_returned": len(items), "items": items}


@app.get("/api/amazon/search")
def search_public_amazon_items(
    request: Request,
    q: str = Query(min_length=2, max_length=100),
    limit: int = Query(default=10, ge=1, le=10),
    offset: int = Query(default=0, ge=0, le=90),
    sort: str = Query(default="bestMatch", pattern="^(bestMatch|price|newest)$"),
) -> dict[str, Any]:
    """Search Amazon.ca with bounded, cached Creators API requests."""
    client_key = request.client.host if request.client else "unknown"
    try:
        return amazon_api.search_public_items(
            q.strip(),
            client_key=client_key,
            limit=limit,
            offset=offset,
            sort=sort,
        )
    except amazon_api.AmazonApiError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


MAX_RAKUTEN_FEED_BYTES = 25 * 1024 * 1024


async def read_limited_request_body(request: Request, max_bytes: int) -> bytes:
    """Read an upload incrementally and reject it before buffering beyond its limit."""
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > max_bytes:
            raise HTTPException(
                status_code=413,
                detail="Feed exceeds the 25 MB upload limit.",
            )
        body.extend(chunk)
    return bytes(body)


@app.post("/api/admin/imports/rakuten/preview")
async def preview_rakuten_feed_endpoint(
    retailer_id: int,
    request: Request,
    expected_merchant_id: str,
    is_delta: bool = False,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> dict[str, Any]:
    """Validate a feed and summarize it without changing the database."""
    raw = await read_limited_request_body(request, MAX_RAKUTEN_FEED_BYTES)
    if not raw:
        raise HTTPException(status_code=400, detail="Feed file is empty.")
    try:
        payload = (
            gzip.GzipFile(fileobj=io.BytesIO(raw)).read(MAX_RAKUTEN_FEED_BYTES + 1)
            if raw.startswith(bytes((31, 139)))
            else raw
        )
        if len(payload) > MAX_RAKUTEN_FEED_BYTES:
            raise ValueError("Decompressed feed exceeds the 25 MB limit")
        catalog = parse_product_catalog(payload.decode("utf-8-sig"), is_delta=is_delta)
        if catalog.merchant_id != expected_merchant_id.strip():
            raise ValueError("Advertiser ID does not match the confirmed ID.")
        retailer = db.get(models.Retailer, retailer_id)
        if retailer is None:
            raise ValueError("Selected Worthly retailer does not exist.")
        availability: dict[str, int] = {}
        currencies: dict[str, int] = {}
        for item in catalog.products:
            key = item.availability or "unspecified"
            availability[key] = availability.get(key, 0) + 1
            currencies[item.currency] = currencies.get(item.currency, 0) + 1
        return {
            "valid": True,
            "merchant_id": catalog.merchant_id,
            "merchant_name": catalog.merchant_name,
            "generated_at": catalog.generated_at,
            "retailer_name": retailer.name,
            "is_delta": catalog.is_delta,
            "record_count": len(catalog.products),
            "records_with_price": sum(item.price is not None for item in catalog.products),
            "records_with_upc": sum(bool(item.upc) for item in catalog.products),
            "records_with_mpn": sum(
                bool(item.manufacturer_part_number) for item in catalog.products
            ),
            "availability": availability,
            "currencies": currencies,
            "sample_products": [item.name for item in catalog.products[:5]],
            "database_changed": False,
        }
    except (UnicodeDecodeError, gzip.BadGzipFile, EOFError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/admin/imports/rakuten")
async def import_rakuten_feed_endpoint(
    retailer_id: int,
    request: Request,
    expected_merchant_id: str,
    is_delta: bool = False,
    db: Session = Depends(get_db),
    _: bool = Depends(require_admin),
) -> dict[str, Any]:
    """Import a validated Rakuten TXT feed; send raw TXT or gzip bytes as the body."""
    raw = await read_limited_request_body(request, MAX_RAKUTEN_FEED_BYTES)
    if not raw:
        raise HTTPException(status_code=400, detail="Feed file is empty.")

    try:
        payload = (
            gzip.GzipFile(fileobj=io.BytesIO(raw)).read(MAX_RAKUTEN_FEED_BYTES + 1)
            if raw.startswith(bytes((31, 139)))
            else raw
        )
        if len(payload) > MAX_RAKUTEN_FEED_BYTES:
            raise ValueError("Decompressed feed exceeds the 25 MB limit")
        source = payload.decode("utf-8-sig")
        catalog = parse_product_catalog(source, is_delta=is_delta)
        if catalog.merchant_id != expected_merchant_id.strip():
            raise ValueError(
                f"Advertiser ID mismatch: feed contains {catalog.merchant_id}, "
                "but the confirmed ID does not match. No records were imported."
            )
        return import_rakuten_catalog(db, catalog, retailer_id)
    except (UnicodeDecodeError, gzip.BadGzipFile, EOFError, ValueError) as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        logger.exception("Rakuten feed import failed")
        raise HTTPException(status_code=500, detail="Rakuten feed import failed.") from None
