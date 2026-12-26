# Worthly frontend

The Worthly frontend is built with React, TypeScript, Vite, Tailwind CSS, and Bun.

## Requirements

- Bun 1.5.0 (see the repository's `.bun-version`)
- A supported browser for local testing

## Development

From this directory:

```bash
bun install
bun run dev
```

## Quality checks

```bash
bun run lint
bun run test:unit
bun run test:e2e
bun run build
```

Playwright browser tests also require the Chromium browser binary:

```bash
bunx playwright install chromium
```

The Python/FastAPI backend is maintained separately in `backend/` and continues to use Python tooling.
