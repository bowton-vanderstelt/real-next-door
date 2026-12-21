# Sprint 1 task contract

## Objective
Prove that only a verified fictional guardian with current authority can enable neighborhood visibility and that any active linked guardian can intervene.

## Existing behavior to preserve
Keep the nine Python scenarios, fee rules, health endpoint, deployment locks, outbox atomicity and fake-clock utilities. Base this PR on Sprint 0 commit 0af235de. No changes to the foundation branch or main.

## Explicit scope
Session management, role selection, synthetic neighborhood verification, guardian invitations, authority, weekly hours and curfew limits. The visible worker list only demonstrates consent filtering.

## Out-of-scope work
Real accounts, public signup, addresses, money, actual identity providers, job discovery, agreement votes, notifications infrastructure, export, TOTP and advanced geography remain deferred. Adult verification comes from synthetic seed data only.

## Schema changes
0002 adds Argon2id fixture credentials, verified-adult and fixture attributes, role-bound sessions, scoped memberships, verification requests, invitation digests, links, versioned policy, history and a filtered worker view. 0003 records command receipts. Five role assignments cover four accounts. Reset clears mutable identity state, sessions and receipts while retaining consent and audit history. CI also runs against the stacked base.

## Required authorization rules
Fastify accepts same-origin JSON mutations up to 4096 bytes. Sessions use an eight-hour random opaque token in a Secure, HttpOnly, SameSite Strict host cookie. Store only its digest. POST /api/login verifies credentials and assigned role. POST /api/role selects an existing assignment. POST /api/logout accepts all=true for all devices or false for this session. Demo switching is separate from authenticated role selection. Production refuses demo switching, seeded login and existing fixture sessions. Login and demo each allow ten attempts per minute per source IP. Command limit is forty. Limits are process-local and requests through the local web proxy share its IP.

GET /api/me returns current role-scoped data with no-store caching. Homeowners see aliases in their own active neighborhood only. Admin review and suspension require active membership in the target area and forbid self-action. Verification accepts only synthetic west and east points. PostGIS determines the requested area. Never accept a supplied adult or verification flag.

## State-transition preconditions
POST /api/command accepts the strict action variants in packages/contracts/identity.ts. Only pending requests may be approved or rejected. Suspension invalidates sessions and invitations. A worker issues one eight-digit code valid for ten minutes and at most five attempts. Issuing another replaces it. A verified guardian must confirm the child and present the code. The first link designates the approver. Additional links allow oversight and revocation only. Transfer authority before removing an approver with other guardians. Changing authority or unlinking clears consent. Never use a primary worker's guardian to authorize another child.

The designated guardian sets weekly hours and Denver curfew and may grant consent. Eligibility enforcement for jobs is deferred. Revocation immediately excludes the child from subsequent homeowner reads. Existing homeowner pages refresh on focus and poll every five seconds. Identity changes write identity.changed or consent.revoked in the same transaction. The worker records a durable audit effect. Future invitations, dispatch, messages, caches and notifications must consume revocations and recheck current authority. No delivery to external services.

## Required success cases
Demonstrate password login, dual roles, guardian linking, grant, policy edit, second guardian intervention, authority transfer, membership approval and logout-all. Observe visibility with a separate homeowner cookie.

## Required failure cases
Reject stale writes, replay, wrong origin, oversized and non-JSON mutations, missing roles, suspended sessions, unverified guardians, expired or exhausted codes and production demo access. Protect consent history from edits.

## Concurrency and retry behavior
Each identity command needs a UUID Idempotency-Key. A repeated actor/key returns 409 without replaying sensitive responses. Reload current state before retry. Failed code attempts commit once. Lock child policy and compare version on edits. Serialize session commands, condition verification decisions on pending status and enforce one designated link per child in PostgreSQL.

## Verification commands
Run pnpm run setup twice, pnpm typecheck, pnpm lint, pnpm test, pnpm test:integration, pnpm demo:reset twice, pnpm build and pnpm test:e2e. Run python3 -B -m unittest -v in sprout. Use a fresh local demo before the browser suite.

## Expected evidence of completion
Review PR diff against Sprint 0, isolated PostGIS test output, separate-browser visibility assertions, axe checks, production build, Python results and unchanged protected refs.
