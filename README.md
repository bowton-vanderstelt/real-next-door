# BowTon Jobs

Small jobs. Big opportunities.

Sprint 0 provides a simulation-only health screen, local database, worker and [foundation contracts](docs/contracts). The Python reference stays isolated in sprout/.

## Local setup

Use Node 24.22.3, pnpm 11.25.0, Docker with Compose v2 and Python 3. Run from the workspace root.

```sh
pnpm run setup
pnpm exec playwright install --with-deps chromium
pnpm dev
```

Setup creates .env from .env.example on first use, installs locked dependencies, starts PostGIS on loopback port 55432, marks the dedicated Compose database and migrates and seeds it. Keep the local credentials confined to this disposable service. Compose alone starts only the database. Open http://localhost:3000 for the Next.js shell. It reads Fastify on port 4000 server-side. The worker polls the same database. Stop with Ctrl+C and use docker compose -f infra/docker-compose.yml stop to stop PostGIS.

## Verification

```sh
pnpm typecheck && pnpm lint
pnpm test
pnpm test:integration
pnpm test:e2e
pnpm build
(cd sprout && python3 -B -m unittest -v)
```

Integration uses a fresh database created and dropped by the local Postgres role. Browser tests start dev if needed and scan with axe. Set CHROMIUM_PATH to use installed Chromium. CI uses its own marked service. No provider keys required.

Use pnpm demo:reset to replace mutable fixture data in the marked local database. Audit history persists. pnpm demo:storm and pnpm demo:advance-time are guarded stubs. See [deployment limits](docs/contracts/feature-flags.md) and the [weather decision](docs/contracts/weather-feasibility.md).
