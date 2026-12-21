# Sprint 3 task contract

## Objective

Complete one fictional neighborhood job from posting through a balanced simulated payment, with attributable approvals and an intervention path before any conversation.

## Existing behavior to preserve

Branch from Sprint 2 at b63ed9c. Keep all four deployment locks, the restricted catalog, role-specific sessions, active adult authority, consent and neighborhood checks, the nine Python scenarios and the 10% half-up commission. Keep the in-memory preview private. Only the separate Post job command persists an approved category, time, neighborhood and proposed gross. Each invitation uses a job-specific candidate reference. The API never accepts a supplied owner, guardian authority, balance, home address or arbitrary message.

## Explicit scope

One-hour outdoor service in Denver time, a 12-state job, invitations, role-specific offers and approvals, simulated prepayment and withdrawal, manual completion, review, preset conversation, report, hide, block and admin settlement. GET /api/me includes role-scoped work cards and available earnings. Existing polling also refreshes guardian and admin cards. POST /api/jobs accepts the strict action schemas in packages/contracts/jobs.ts. Mutations return an acknowledgement, new job ID or withdrawn cents. Fetch the current card after a write.

## Out-of-scope work

No public registration, real identity, exact residential location, payment provider, realtime transport, free text, uploads, subscription or weather dispatch. No automatic deadlines or refund scheduler. A funded reschedule remains in negotiation until approved or canceled. The simulator uses safe conditions by default. Tests inject unsafe conditions and a service clock. Simulate scheduled start selects the job's scheduled instant for one command on a marked local demo database in development, test or demo. It does not change the system clock.

## Schema changes

0005_jobs adds jobs, job_invitations, immutable job_terms and job_votes, job_messages with an independent sequence, job_reviews, reports with evidence, moderation_actions, disputes, dispute_settlements, ledger_transactions and ledger_entries. Reuse the existing blocks, receipt and outbox tables. Reset clears fictional job data with the other fixtures. The worker recognizes job.changed. CI includes the stacked base and runs the shared demo browser scenarios serially.

## Required authorization rules

Authenticate the active role and recheck membership. Homeowners post, invite eligible candidates, fund and confirm their own jobs. Only the invited worker may claim an invitation. The designated guardian allows conversation. All authorized linked guardians can inspect, send labeled preset replies, intervene, report and block. Only the designated guardian approves commercial terms or withdraws that child's available earnings. Reject a linked homeowner and require distinct worker, guardian and homeowner identities. Only a nonparty neighborhood admin may resolve reports or settle disputes.

## State-transition preconditions

Use [job transitions](job-transitions.md). Multiple pending invitations are allowed. The first successful acceptance invalidates competing invitations. Declining the last invitation returns the job to Posted. An offer in negotiation replaces the current proposal and counts as the proposer's vote. Snapshot the exact parties, private fictional location reference, task, equipment, service window, mode, price, commission, cancellation, required roles and inapplicable subscription and weather fields. Require all three roles on the same revision. Recheck consent, eligibility, blocks, current designated guardian and funding before work. No price changes after funding. A new time requires another revision and fresh approvals while keeping the original capture.

Prepayment debits clearing and credits job liability. Full release or settlement debits the liability, credits worker earnings net of the rounded fee, credits platform revenue and routes any remainder to refund clearing. Pre-start cancellation refunds 100% without a fee. Withdrawals debit worker payable and credit clearing. Use signed USD cents, positive for debit. Database triggers reject unbalanced or empty transactions at commit, later postings to sealed headers and edits to history.

Reporting captures the job, terms and messages. Hiding suppresses the conversation and reviews while retaining evidence. A block stops contact, invalidates pending invitations and refunds funded unstarted work between the pair. Working and confirmation move to dispute. Consent loss prevents further participation and triggers protected settlement during work. Before work, loss of consent prevents start and leaves manual cancellation available.

## Required success cases

The nine reference scenarios run in tests/jobs.test.ts under their original scenario names. Roles and account tests use authenticated synthetic fixtures and a saved skill instead of public signup. Matching uses catalog restrictions and separate competing-invite tests. Posting checks three eligible candidates. Membership tests exercise verification, consent and suspension. Payment, refund, dispute and reschedule preserve the prototype amounts and single capture. The browser checks a $50 release ($45 worker and $5 fee), $50 pre-start refund and a $20 gross award ($18 worker, $2 fee and $30 refund).

## Required failure cases

Reject wrong roles, stale approvals, duplicate votes, unapproved funding, duplicate release, invalid awards, unfunded starts, occupied funded slots, unsafe or premature starts, arbitrary chat, revoked access and duplicate withdrawals. A secondary guardian cannot replace the homeowner. Reject stale commercial revisions with TERMS_REVISION_STALE and stale job versions with JOB_VERSION_CONFLICT.

## Concurrency and retry behavior

Each command requires a UUID Idempotency-Key. Reusing an actor/key returns DUPLICATE_COMMAND without repeating effects. Reload before retrying with new intent. Serialize authenticated demo writes under a PostgreSQL advisory lock before session locks to order policy changes and pair-wide interventions. This intentionally limits throughput for the small simulation. Lock job rows and require an atomic conditional version increment. Message, review and reporting events do not invalidate votes. A designated guardian link lock protects the full-balance withdrawal. Unique indexes limit each job to one capture and one final disposition. Persist votes, money and outbox events within the command transaction.

## Verification commands

Run pnpm run setup twice, pnpm typecheck, pnpm lint, pnpm test, pnpm test:integration, pnpm demo:reset twice, pnpm build and pnpm test:e2e. In sprout run python3 -B -m unittest -v. Verify APP_ENV=production pnpm demo:reset refuses the operation. Browser tests require a fresh demo database.

## Expected evidence of completion

Inspect the stacked PR diff, both CI runs, unchanged protected branch tips and Python tree, real PostgreSQL balance and race assertions, four-session browser results, production build and axe scans.
