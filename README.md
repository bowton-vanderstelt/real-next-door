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

Use pnpm demo:reset to replace mutable fixture data in the marked local database. Audit history persists. pnpm demo:storm replays fictional station readings. pnpm demo:advance-time remains a guarded stub. See [deployment limits](docs/contracts/feature-flags.md) and the [weather decision](docs/contracts/weather-feasibility.md).

## Sprint 1 identity simulation

Use http://localhost:3000 in local development. Choose Explore the demo, then Profile → Preview as → Helper. Return to Profile and create a link code. Switch to Guardian via Profile, reopen Profile, enter the code, confirm the fictional child and grant consent. Open Homeowner in a separate browser profile to check visibility before and after revocation. The Homeowner account also has the Guardian role for testing additional links. Admin can review requests for the second synthetic polygon and suspend memberships.

For password login use demo-WORKER with fictional-worker, demo-GUARDIAN with fictional-guardian, demo-HOMEOWNER with fictional-homeowner or demo-ADMIN with fictional-admin. These public demo fixtures are disabled in production. Never reuse their passwords. See the [Sprint 1 contract](docs/contracts/sprint-1.md).

## Sprint 2 catalog and preview

After granting consent, choose Homeowner and open Compose a job. On the suggested Saturday, compare Water plants at 10:00 with Sweep a path at 10:00. The fictional worker qualifies for watering only. Try Rake leaves at 14:00 and 15:00 to see the end of the worker's shift. In Worker, open My services and availability to edit offerings, weekend slots and days off.

Schedule changes persist. Saved drafts persist privately under My Jobs → Drafts. Unsaved edits disappear on reload. See the [Sprint 2 contract](docs/contracts/sprint-2.md).

## Sprint 3 one-off simulation

The preview remains private until you select **Post job**. Use fresh fictional data, link the worker and grant consent as in Sprint 1. In Homeowner, preview Saturday raking at 10:00 and post for $50. Invite the fictional worker. Accept as Worker, allow conversation as Guardian, then send an offer as Worker. Approve as Guardian and Homeowner and select **Pay (simulated)**.

Use **Simulate scheduled start** as Worker for an immediate demo, finish and confirm as Homeowner. The worker earns $45. A designated guardian can simulate withdrawal. Separate posted jobs can demonstrate cancellation before start or dispute after start. For a partial settlement enter a $20 gross award as Admin. All amounts are fictional.

Read the [Sprint 3 contract](docs/contracts/sprint-3.md) for the state, privacy, ledger, evidence and retry rules.

## Sprint 5 financial simulation

Stop development processes before applying migrations with `pnpm run setup`, then restart with `pnpm dev`. Use only fictional accounts. The [Sprint 5 contract](docs/contracts/sprint-5.md) covers changes to the [Sprint 4 intervention rules](docs/contracts/sprint-4.md).

1. Follow the one-off simulation above. Expand **Payment activity** to inspect the capture and subsequent refund attempts.
2. After release, use the designated guardian's simulated withdrawal. The reserved balance drops immediately. The worker records bank payout separately from the connected transfer.
3. In a separate admin session, expand **Financial review** to inspect callback counts and differences. Simulate a chargeback on a completed capture, verify that earnings stay unchanged, reverse the chargeback and acknowledge the review.
4. Run `pnpm test:integration` to exercise accelerated confirmation and dispute timing without changing the machine clock.

## Sprint 6 · Recurring weekend service

Stop the dev processes and run `pnpm run setup` before restarting with `pnpm dev`. The [five task contracts](docs/contracts/sprint-6.md) cover the new approval and funding rules.

1. Use separate browser profiles for the demo homeowner, worker and guardian. Link the fictional worker and grant consent. For fallback, use Admin → Recurring service → Prepare fictional backup in the marked demo database. In a separate profile sign in as Worker with `demo-BACKUP` and `fictional-worker`. Link that child by code and grant consent too.
2. As homeowner open Recurring service. Choose a primary and optionally a distinct backup. Try weekly leaf raking on Saturday at 10 for $50 with a $200 monthly cap. Proposing records homeowner approval. Each named worker and their designated guardian must approve the same revision.
3. Pause, skip the next visit, then resume. Decline a primary offer to see the backup offer. Accept as backup and wait for the worker process to confirm simulated funding. Propose another series for the same time to see conflict handling. Selecting the payment attention option instead holds the visit until the homeowner uses the payment link or the funding window closes.
4. Offers appear during eligible Denver hours. For a reproducible local walkthrough outside those hours, start with `VISIT_TEST_DAYTIME=true pnpm dev` on the marked nonproduction demo database. This pins offer time to 10 on weekends or 16 on weekdays. Funding and job clocks still advance normally. Restart without this setting to exercise expiration. The neighborhood broadcast flag defaults off.

## Sprint 7 · Replay a weather visit

Run `pnpm run setup` to migrate before starting the app. Use the same fictional accounts, guardian link and Denver working hours described above. The [Sprint 7 contracts](docs/contracts/sprint-7.md) explain eligibility, evidence and the simulation boundary.

1. As homeowner, open Recurring service and choose a primary worker, an approved outdoor service and an available weekend hour. Select snowfall under Weather trigger. Leave the threshold at 3 inches, the comparison at “At least” and the window at 12 hours. Use a fresh session for each role. Approve the proposal as the worker and their designated guardian.
2. As admin, open Recurring service → Storm simulator. Replay 12 hours to deliver twelve quarter-inch increments. Alternatively, run `pnpm demo:storm` for Solterra Demo. Replaying the same batch preserves observation IDs. “More than” requires another increment above 3 inches in the window.
3. Inspect both inboxes and the offer explanation. Before acceptance try correcting below the threshold, then above. Accept and wait for simulated capture. Extend to 30 hours and revise the peak. Review the owner and admin notices and verify the job still has its original price. Mark unsafe to prevent a start, then clear the hazard.
4. Six dry hours end the episode. Next episode starts a different visit if the season, cooldown, approved hours and capacity permit it. For the missing-hour scenario start with a fresh fixture or a different metric. The homeowner must attest actual conditions or wait for a complete measurement window. Check current episode never bypasses a measured result.

The replay uses a fixed 48-hour historical fixture per metric anchored at the first run. Use the marked local demo reset only when ready to replace all demo state. There is no external weather fetch or live billing.

## Sprint 8 neighborhood demo

Use separate demo browser sessions for Admin, Worker, Guardian and Homeowner. Link the fictional worker and grant consent in the Guardian Hub. With Admin, open Neighborhood and enable feed, search and Faves. SMS is optional and starts off.

1. As Worker, showcase leaves and submit a synthetic PNG for review. As Admin, inspect and approve the image only if safe.
2. As Homeowner, search for rake, save the search, add a fave and recommend the service. As Guardian, reply and react. Report a post and use Admin to hide it. Revoke consent and check the saved search again.
3. Subscribe to local channels, send a test alert and check Delivery history after the worker drains the outbox. The generic messages stay in the simulation. Quiet hours can defer them.
4. Replay a storm from Recurring service. Open Neighborhood for the tracker and Weather alerts for observations and threshold evidence.

The default sinks use private database storage and need no external credentials or network services. For optional loopback mirrors run
`docker compose -f infra/docker-compose.yml --profile local up -d mailpit minio`
and start with `LOCAL_MAILPIT=true LOCAL_MINIO=true pnpm dev` in development or demo. Inspect Mailpit on port 8025. Push endpoints are fictional UUIDs. SMS uses only local capture. Media remains behind authenticated access even after review. No production services are connected.

## Sprint 9 release candidate

See [the simulation runbook](docs/release.md) for image builds, locked settings, the secret checklist, accessibility coverage and feature removal. No live deployment is authorized.

## Homeowner job composer

Run `pnpm run setup` to apply migrations through 0017. On fresh local fixtures run `pnpm demo:tour` once for Maya, Leo, job examples, a conversation, a repeat proposal and neighborhood posts. It enables discovery flags only where unset. The tour refuses existing jobs and links. Use `pnpm demo:reset` only when you want to erase local mutable data. Reset before running the browser suite on its own fixtures.

Run `pnpm dev`. Open http://localhost:3000 and select Explore the demo. Profile → Preview as switches between Homeowner, Helper, Guardian and Admin. Use My Jobs for drafts, repeat service and completed work, and Inbox for conversations and updates. Admin tools are separate. See [Option B](docs/contracts/option-b.md).

Select + Post a Job to enter a title and description such as “Please rake the leaves”. Select Location, search Maple Lane or Creek bridge, zoom or drop a pin and attach. Choose Time for a weekend start hour and an estimate. Arrows, Home, End, scroll and tapping a row all select values. The reserved time remains one hour. Choose Job type and Pay, choose See who's available, invite one helper or post for any match, then review and post. Only approved vocabulary appears to others. Use fictional details throughout.

No key is needed. For optional Google park autocomplete and map selection, set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY in the local root .env before starting dev. Restart after changing it. Enable Maps JavaScript API and Places API (New) and restrict the public browser key to the approved local origin and APIs. Search requests when enabled go to Google. Use only public parks. Pins translate to a relative fictional grid. No real residential addresses or Google coordinates are saved. Use the demo map for reproducible picks. Keep the key unset in CI and production.

Local HTTP sessions now use the bowton cookie. Sign in again after upgrading. Production retains the Secure host-only cookie. See docs/contracts/job-composer.md.
