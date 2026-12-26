<div align="center">

<img src="./assets/worthly-logo.svg" alt="Worthly — Know the price. Know the value. Buy smarter." width="680" />

[![Live Website](https://img.shields.io/badge/Live%20Website-Visit%20Worthly-16a34a?style=for-the-badge&logo=googlechrome&logoColor=white)](https://benoj67.github.io/Worthly/)
[![GitHub](https://img.shields.io/badge/GitHub-Source%20Code-181717?style=for-the-badge&logo=github)](https://github.com/benoj67/Worthly)
[![Production Health](https://img.shields.io/github/actions/workflow/status/benoj67/Worthly/health-check.yml?label=Production%20Health&logo=githubactions)](https://github.com/benoj67/Worthly/actions/workflows/health-check.yml)

</div>

---

Worthly brings product information, retailer offers, and pricing data together so shoppers can compare options and make more informed purchasing decisions.

## ✨ What Worthly is building

- **Product discovery** — Browse a database-backed product catalogue.
- **Price comparison** — Compare current retailer offers for the same product.
- **Price history** — Keep historical price observations to provide context beyond a single price.
- **Product matching** — Use identifiers such as UPC, EAN, GTIN, and brand-aware manufacturer part numbers to help match equivalent products.
- **Retailer offers** — Store retailer-specific product links, availability, images, and offer details.
- **Catalogue imports** — Ingest affiliate product catalogues, with Rakuten feed parsing, preview, and import workflows.
- **Deal insights** — Surface pricing signals to help shoppers assess value.

> Worthly is actively under development. Retailer coverage, catalogue size, and feature availability will grow as data partnerships and integrations come online.

## 🧰 Built with

<div align="center">

[![Technology stack](https://skillicons.dev/icons?i=react,ts,vite,tailwind,py,fastapi,postgres,github&perline=8)](https://skillicons.dev)

</div>

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite, Bun 1.5 |
| Styling | Tailwind CSS |
| Backend API | Python, FastAPI |
| Database | PostgreSQL |
| Data access | SQLAlchemy |
| Schema migrations | Alembic |
| Frontend hosting | GitHub Pages |
| API hosting | Render |
| Database hosting | Neon |
| Product data integration | Rakuten Advertising feeds |

## 🏗️ Architecture

<div align="center">

```text
                       SHOPPERS
                          |
                          v
             React + TypeScript (Vite)
                    GitHub Pages
                          |
                    HTTPS / REST
                          |
                          v
                  FastAPI Backend
                       Render
                          |
                          v
                    PostgreSQL
                        Neon
                          ^
                          |
              Retailer / Affiliate Feeds
                  Rakuten Imports
```

</div>

The frontend uses Bun for JavaScript/TypeScript dependency management, scripts, and development tooling. It communicates with the API for product and retailer data. The Python backend manages catalogue records, retailer offers, product identifiers, and price observations. Database schema changes are managed through Alembic.

## 🚀 Local development

### Prerequisites

- [Bun 1.5.0](https://bun.com/docs/installation)
- Python 3.11 or newer
- PostgreSQL, or a compatible Neon database

### Frontend

```bash
cd worthly
bun install
bun run dev
```

Other frontend commands:

```bash
bun run lint
bun run test:unit
bun run test:e2e
bun run build
```

### Backend

```bash
cd worthly/backend
python -m venv .venv
```

Activate the virtual environment, then install the backend dependencies:

```bash
# Windows PowerShell
.venv\\Scripts\\Activate.ps1

# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

Configure the backend environment before starting the API. At minimum, set `DATABASE_URL` to your PostgreSQL connection string. Admin-only operations also require `WORTHLY_ADMIN_TOKEN`. Keep secrets in environment variables or a local, untracked `.env` file—never commit credentials.

Run database migrations and start the API:

```bash
alembic upgrade head
uvicorn main:app --reload
```

The API runs locally at `http://localhost:8000` by default.

## 🔒 Data integrity and security

Worthly is designed around reliable product identity and trustworthy comparisons:

- Product identifiers are normalized before matching.
- Manufacturer part number matching requires a matching brand to reduce accidental cross-brand matches.
- Price comparisons keep currencies separate rather than ranking unlike currencies together.
- Historical price records are retained when offers change.
- Catalogue imports validate feed structure and advertiser identity before writing data.
- Administrative write and import operations are protected by a server-side admin token.

## 🛠️ Production operations

Worthly runs an hourly production health check against the website, API, database connection, and public catalogue endpoints. See the [operations guide](./docs/operations.md) for monitoring and deployment-verification procedures.

## 🗺️ Roadmap

Current development priorities include:

- Onboarding and validating retailer product feeds.
- Growing the real product and offer catalogue.
- Improving product matching and catalogue data quality.
- Strengthening price-history and deal insights.
- Building useful price-drop alerts and shopper-facing discovery tools.
- Developing sustainable affiliate monetization while keeping operating costs lean.

## 🔗 Links

- **Live website:** https://benoj67.github.io/Worthly/
- **Source code:** https://github.com/benoj67/Worthly
- **Issues and feedback:** https://github.com/benoj67/Worthly/issues

---

<div align="center">

**Worthly** · *Built to make smarter shopping easier.*

</div>
