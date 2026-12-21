# Sprint 6 task contracts

Each column is an independent task. The simulation locks and all earlier one-off financial invariants apply throughout.

| Contract | Agreements | Calendar | Dispatch | Reservations and funding | Demo |
|---|---|---|---|---|---|
| Objective | Record standing authority | One visit per local slot | Select one eligible worker | Prevent overcommitment | Exercise recurring service |
| Existing behavior to preserve | Designated approver and consent | Denver weekend catalog | Blocks, quiet hours and safety | Confirmed payment before start | Private role views |
| Explicit scope | Revision snapshots and votes | Weekly, alternating, monthly, pause, edit and skip | Primary, preapproved backup, opt-in broadcast | Pending assignment, retry, release and consumption | Role controls and status |
| Out-of-scope work | Real addresses | Weather triggers | Storm episodes | Live charges | Feed and PWA |
| Schema changes | Subscriptions and revisions | Occurrences | Dispatches and offers | Capacity and spending holds | None |
| Required authorization rules | Owner proposes, workers and their own guardians approve | Owner controls future visits, guardians can intervene | Candidate accepts, fresh designated approval for broadcast | Owner funds, worker starts | Current verified session |
| State-transition preconditions | Current revision and distinct parties | Approved season and valid window | Delivered, unexpired, safe and authorized | Atomic limits and current agreement | Current visibility |
| Required success cases | Standing and fresh votes | DST, restart and edits | Decline and fallback | Capture schedules exactly once | Weekly approval, pause and skip |
| Required failure cases | Reject stale votes | No duplicate after downtime | Reject losing offers | Reject cap or capacity overflow | No personal location |
| Concurrency and retry behavior | Session receipt and revision lock | Original local key | Locked dispatch and offer | Shared write lock and provider ID | Reload after mutation |
| Verification commands | pnpm test:integration | pnpm test | pnpm test:integration | pnpm test:integration | pnpm test:e2e and pnpm build |
| Expected evidence of completion | Vote rows | Calendar and restart tests | Race assertions | Ledger, hold and outbox checks | Playwright and axe |

Changes from Sprint 5

- Standing terms authorize unchanged visits. Rescheduling an accepted visit requires three fresh job approvals. Preserve the original occurrence key, price and service-month allocation. Changes to future cadence require a new revision. A paused or canceled plan cannot issue fresh offers.
- One-off funding and recurring acceptance share capacity checks. Hold one hour plus a 15-minute travel gap. Apply the weekly hours limit and a separate daily visit count. Monthly gross is measured per subscription in the original Denver service month. Refunds never restore consumed headroom.
- A pending assignment creates an unfunded job and queues a mock capture. Only capture makes it startable. Allow two actionable funding hours bounded by service start. Failed or expired pending assignments release both holds and continue fallback. Always return late captures in full. Never reactivate a terminal job.

## Operating choices

- POST /api/recurring uses the existing authenticated origin, role and request UUID checks. A repeated UUID returns DUPLICATE_COMMAND. Refresh /api/me before retrying with a new request. Use revision numbers for plan commands and offer IDs for responses. Approving an edited series always requires all new votes. Editing suspends unaccepted visits during review. Explicit skips persist for the original local slot.
- Materialize up to one year and offer the next 28 days. Monthly recurrence skips missing month days. The existing weekend catalog applies even on school holidays. Owners can exclude vacation and holiday dates. Use the first fall fold and advance spring gaps to the first valid minute. No catch-up service after a missed start.
- The demo checks assignment on weekdays from 16 to 18 and weekends from 9 to 16, narrowed by quiet hours and curfew. Each new candidate gets a separate response clock. Returning to waiting after a curfew or safety change clears the deadline and redelivery grants a fresh response window. The service start caps both clocks.
- A named backup has a separate standing agreement. Neighborhood fallback requires both enrollment and the broadcast flag. Each broadcast offer requires the current designated guardian's approval before acceptance. No exact location is needed for offers. The approved flat price has no surcharges in this sprint.
- Capacity uses three visits per day by default and the child's weekly hour limit. On whole-hour slots a travel gap rules out immediately adjacent visits. Original service month determines cap allocation even if the funded job moves later. Canceled, unpaid visits release holds. Consumed spending survives refunds.
- The demo serializes commands, deadlines, callbacks and scheduling with the shared transaction lock. The worker recovers from committed occurrence, offer, outbox and payment records. The mock action-required scenario waits for the homeowner to use the existing prepayment operation. Late captures always take the full-refund path. A terminal job is never reused.
