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

## Sprint 1 identity simulation

Use http://localhost:3000 in local development. Choose Worker and create a link code. Switch to Guardian, enter the code, confirm the fictional child and grant consent. Open Homeowner in a separate browser profile to check visibility before and after revocation. The Homeowner account also has the Guardian role for testing additional links. Admin can review requests for the second synthetic polygon and suspend memberships.

For password login use demo-WORKER with fictional-worker, demo-GUARDIAN with fictional-guardian, demo-HOMEOWNER with fictional-homeowner or demo-ADMIN with fictional-admin. These public demo fixtures are disabled in production. Never reuse their passwords. See the [Sprint 1 contract](docs/contracts/sprint-1.md).

## Sprint 2 catalog and preview

After granting consent, choose Homeowner and open Compose a job. On the suggested Saturday, compare Water plants at 10:00 with Sweep a path at 10:00. The fictional worker qualifies for watering only. Try Rake leaves at 14:00 and 15:00 to see the end of the worker's shift. In Worker, open My services and availability to edit offerings, weekend slots and days off.

Schedule changes persist. Job drafts stay private and disappear on reload. The neighborhood board uses fictional examples until job persistence is introduced. See the [Sprint 2 contract](docs/contracts/sprint-2.md).
