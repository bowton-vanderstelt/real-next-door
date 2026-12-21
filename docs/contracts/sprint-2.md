# Sprint 2 task contract

## Objective
Let a verified homeowner preview a fictional outdoor request and see only eligible worker aliases. Let workers maintain their own offerings and see relevant example requests.

## Existing behavior to preserve
Stack on Sprint 1 at 9c9c67b. Keep the identity and consent checks, deployment locks, immutable history, financial rules and untouched Python reference. The existing job contract calls for in-memory drafts. Keep that boundary.

GET /api/me now limits the former consent-only workers field to matches for the first enabled sample. A homeowner linked to the child is excluded, including a secondary guardian. This tighter discovery rule avoids approaching a self-dealing agreement. Reset includes mutable catalog data, the outbox recognizes catalog.changed and CI accepts the Sprint 1 base.

## Explicit scope
The board generates outdoor example requests for next Saturday at 10:00 in America/Denver. Each represents one hour. Homeowners can preview other future weekend dates and hours. The service determines the exact equipment. These simulation defaults have no real-world approval.

| Service | Tool | Ages | Weekend hours including finish |
|---|---|---|---|
| Rake leaves | Hand rake | 12–16 | 10–16 |
| Water plants | Watering can | 12–16 | 09–15 |
| Sweep a path | Broom | 15–16 | 10–16 |

Worker editing supports multiple offerings, one continuous slot per weekend day and up to 30 future full-day exclusions. Weekdays are closed. The demo worker is 14. Available Saturday 10–15 and Sunday 10–12 by default, they offer raking and watering.

## Out-of-scope work
The composer holds a single private draft in browser memory. It contains skill, tool, outdoor flag, local date and start hour. POST /api/board/preview only calculates matches. Reloading or switching roles discards the draft. Other people see example requests only. No jobs table, publication, invitation, votes, booking, payment, dispatch, addresses, personal descriptions, photos or Sprint 3 transitions. No weekly commitments exist yet, so the weekly limit must accommodate the hour and no capacity is reserved.

## Schema changes
Migration 0004 adds service_categories, worker_profiles, service_offerings, worker_availability_slots, availability_exceptions and directional blocks. The allowlist lives in packages/domain/catalog.ts. The database can disable a service. The block relation supports checks in either direction. Moderation controls remain deferred. Synthetic seed runs initialize a missing worker profile once and preserve edits on repeated setup.

## Required authorization rules
Authenticate every request. Session role and active home membership determine scope. Homeowners cannot edit offerings. Workers cannot preview other workers or edit someone else's schedule. Workers can privately configure services before consent. No discovery until the designated verified adult and worker have active membership and current consent. The visible_workers view enforces those predicates. Match the viewer's neighborhood, exclude blocked pairs and linked adults, and require the full hour within age, skill, category, weekly cap, curfew and availability constraints.

Expose aliases only for eligible matches. Show neighborhood, never precise location. No schedule, exception, reason, age or private identifier in results. Only the worker receives their own schedule. Recheck on each read, on focus and every five seconds while the board is open.

## State-transition preconditions
POST /api/command action schedule replaces the caller's skills, slots and exceptions together. Require current revision, enabled skills within age limits, unique entries, ordered whole hours within 09–16, and future exception dates. Invalid inputs fail closed. Successful edits increment revision and enqueue catalog.changed in the same transaction. A schedule cannot override a platform or guardian rule.

## Required success cases
Preview watering at 10:00 and raking at 14:00 on Saturday after guardian consent. Validate the multi-worker match set in isolated PostGIS, save a multi-skill schedule and observe revocation without exposing private attributes.

## Required failure cases
Reject private input fields, indoor work, disallowed tools, invalid dates, invalid slots, ineligible offerings and unauthorized writes. Exclude age mismatches, missed hours, days off, blocked pairs, missing consent, related homeowners and other neighborhoods.

## Concurrency and retry behavior
Use the existing actor and UUID Idempotency-Key receipts. Concurrent writes with one expected revision have one winner. On STALE_SCHEDULE reload before editing again. Failed replacement rolls back the entire transaction. Previews are read-only and confer no rights.

## Verification commands
Run pnpm run setup twice, pnpm typecheck, pnpm lint, pnpm test, pnpm test:integration, pnpm demo:reset twice, pnpm build and pnpm test:e2e. Run python3 -B -m unittest -v in sprout. Run the browser suite against fresh fictional data.

## Expected evidence of completion
Review the stacked diff, CI results, PostGIS rollback and privacy assertions, browser checks for both positive and negative matches, axe scans, production build, and unchanged protected branch tips and sprout tree.
