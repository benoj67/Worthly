# Backend database migrations

Worthly uses Alembic to version PostgreSQL schema changes.

## Local setup

Install backend dependencies:

```bash
pip install -r requirements.txt
```

Set `DATABASE_URL` to the normal application connection string. For Neon, application traffic should use the pooled connection string.

Set `DATABASE_URL_MIGRATIONS` to the direct, non-pooler connection string before running migrations:

```bash
alembic upgrade head
```

The migration environment refuses to use a Neon pooler URL for migrations unless an explicit direct migration URL is provided.

## Render deployment

After this change is merged, configure the Worthly API service's start command to run migrations before starting Uvicorn:

```bash
alembic upgrade head && uvicorn main:app --host 0.0.0.0 --port $PORT
```

Add `DATABASE_URL_MIGRATIONS` to the Render service using the direct Neon connection string. Keep the existing pooled `DATABASE_URL` for normal API traffic. Do not put either connection string in GitHub or the frontend.

The initial migration is idempotent because Worthly's original three tables were created before Alembic was introduced. It creates those tables only if absent, then adds the product identifier table and indexes. The migration has been checked against an isolated Neon development branch; production has not been changed by this PR.

## Product identifiers

The `product_identifiers` table supports GTIN, UPC, EAN, MPN, ASIN, and ISBN values. GTIN, UPC, and EAN share one global normalized-value namespace because they represent overlapping GS1 identifier formats. ASIN and ISBN values are globally unique within their own identifier types. MPNs are unique per product because manufacturer part numbers are not globally unique across brands.

Migration `0005_gtin_family_uniqueness` adds a PostgreSQL partial unique index across normalized GTIN/UPC/EAN values. Its preflight check stops the migration if existing records already contain a duplicate across this family; resolve those conflicting records before retrying the deployment.

The API exposes public reads at `GET /api/products/{product_id}/identifiers` and admin-token-protected writes at `POST /api/products/{product_id}/identifiers`.
