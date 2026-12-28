# Worthly production operations

## Automated health checks

The `Worthly production health checks` workflow runs hourly and can also be started manually from **GitHub → Actions → Worthly production health checks → Run workflow**.

It checks:

1. The GitHub Pages website responds successfully.
2. The FastAPI health endpoint responds.
3. The API can connect to Neon PostgreSQL.
4. The public product and category endpoints respond.

A failed check makes the workflow fail. GitHub Actions can notify repository watchers according to their notification settings; it is not a substitute for a dedicated paging service.

## Deployment verification

After a merge to `main`:

- Check the GitHub Actions deployment workflow for a successful Pages deployment.
- Check the Render service's latest deployment and confirm it is **Live**.
- Review Render application logs if the API fails to start.
- Confirm the Alembic migration step completes before Uvicorn starts.

## Catalogue freshness

The admin-only catalogue health panel reports:

- Product, retailer, offer, and price-history counts.
- Products without images or product identifiers.
- Products whose latest recorded price is older than seven days.
- The latest price observation and retailer-offer update timestamps.

A stale price metric is a signal to investigate the source feed and import schedule; it does not itself mean that the retailer's current price is incorrect.

## API cross-origin access

The API allows browser requests only from the production GitHub Pages site, the production
Cloudflare Worker, and the local Vite development server by default. Only `GET` and `POST`
requests and the `Authorization` and `Content-Type` headers are allowed through CORS.

To add a trusted staging or custom frontend origin without changing application code, set
`WORTHLY_CORS_ORIGINS` in the Render service environment to a comma-separated list of complete
origins (scheme and host, without paths), for example:

```text
WORTHLY_CORS_ORIGINS=https://benoj67.github.io,https://staging.example.com
```

When this variable is set, it replaces the defaults rather than extending them. Review every
origin before adding it; do not use a wildcard for a credential-enabled API. Restart or redeploy
the API after changing the variable.

## Price-history query indexes

Migration `0004_price_history_indexes` adds three composite PostgreSQL indexes for the API's
latest-offer, legacy retailer-price, and currency-specific analytics queries. The migration uses
PostgreSQL concurrent index creation so normal reads and writes can continue while the indexes
are built. It requires a direct (non-pooler) Neon connection, as configured by
`DATABASE_URL_MIGRATIONS`. Allow the migration to finish before considering the deployment
healthy; index creation can take longer as price history grows.


## Product identifier uniqueness

Migration `0005_gtin_family_uniqueness` enforces one global namespace for normalized GTIN, UPC, and EAN values using a PostgreSQL partial unique index created concurrently. The migration checks for existing duplicate values before creating the index and fails safely rather than selecting a product automatically. If deployment stops at this migration, inspect duplicate GTIN-family values in `product_identifiers`, resolve the product assignments, and rerun the migration. The migration must complete before the API is considered healthy.
