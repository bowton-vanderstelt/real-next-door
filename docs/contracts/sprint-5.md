# Sprint 5 financial contracts

Each column defines a separate task. All amounts are simulated integer USD cents. No credentials, public callback endpoint, live adapter or subscriptions.

| Contract | Payment and refunds | Withdrawal | Reconciliation | Deadline processing | Financial views |
|---|---|---|---|---|---|
| Objective | Confirm funds once | Reserve before transfer | Protect earned money | Resolve overdue work | Show current outcomes |
| Existing behavior to preserve | One prepayment across reschedules | Designated adult only | Immutable balanced history | Single settlement path | Role-scoped private reads |
| Explicit scope | Attempts, mock callbacks, refund clearing | Transfer then bank payout | Differences, chargebacks, linked reversal | Funding expiry, confirmation and dispute SLA | Attempts, receipts, eligibility, admin review |
| Out-of-scope work | Live funds | Real accounts | External accounting | Dispatch | Public reports |
| Schema changes | Provider operations, receipts, mock results | Withdrawal reservations | Review records, linked headers | Durable due work | Read existing rows |
| Required authorization rules | Approved owner pays, internal callback only | Verified designated guardian | Independent neighborhood admin | Internal worker under write lock | Active role, membership, current link |
| State-transition preconditions | Current approved revision and capacity | Positive spendable balance | Confirmed original operation | Due time and matching current state | Current session |
| Required success cases | Capture and partial or full refund | Reserve, transfer and payout once | Match provider totals and reverse loss | Release after 48 hours, remind at 24/48, escalate at 72 | Browser shows financial results |
| Required failure cases | Duplicate and stale callbacks | Duplicate request, uncertain result | Never debit child on late failure | Dispute excludes release | No cross-party disclosure |
| Concurrency and retry behavior | Stable ID and unique receipt | Hold through uncertainty | Unique case per difference | Ordered deterministic replay and state lock | Read only, review once |
| Verification commands | pnpm test:integration | pnpm test:integration | pnpm test:integration | pnpm test:integration | pnpm test:e2e and pnpm build |
| Expected evidence of completion | One posting per capture | Nonnegative spendable funds | Balanced SQL and review history | Fake clock boundaries and race test | Playwright and axe |

## Contract changes

Sprint 3 direct writes become durable requests. Commit the request and outbox before contacting the deterministic simulator. The API attempts immediate processing for compatibility. The worker recovers outstanding requests from PostgreSQL even if the API exits before publication. An uncertain result retains its reservation until a matching authoritative response arrives. A failed transfer releases the reservation. A failed bank payout leaves the connected transfer intact for review.

Keep historical short account names readable. New postings use the canonical names in the financial lifecycle. The job result shows the refund owed while its independent provider status shows settlement progress. No automatic award follows a dispute timeout. Escalate to a human. At the 48-hour boundary the first valid transaction to lock and transition the job wins. Unfunded jobs expire at the earlier of an explicit deadline and service start. A safety cancellation uses the original full-refund operation.

## Data and recovery

Migrations 0008 and 0009 add payment attempts, persisted simulator results, webhook receipts, withdrawal reservations, reconciliation records, ledger references and financial deadlines. They seed timers for existing unsettled work without recreating historical provider results. A job's gross refund is the amount owed. The refund attempt records whether it was delivered. Old short ledger account names remain readable alongside PROCESSOR_CLEARING, JOB_PAYMENT_LIABILITY, WORKER_PAYABLE, PLATFORM_REVENUE and REFUND_CLEARING.

A withdrawal moves earnings to PENDING_WITHDRAWALS. Successful transfer clears the hold and requests a separate payout. Failed transfer routes the hold through FAILED_TRANSFERS and restores earnings. Mock processor fees use PROCESSOR_FEES and default to zero. Chargebacks on a paid job cover only the amount remaining after refund. CHARGEBACK_CLEARING and PLATFORM_LOSS absorb that amount without reducing earnings. Reversal negates each original header once. Acknowledging a difference never creates postings.

GET /api/finance and the finance section of /api/me expose the last 100 visible attempts. Guardians see current linked account eligibility and held amounts. Active independent neighborhood admins see receipt counts and open reviews. POST /api/finance requires a session, approved origin and UUID Idempotency-Key. Actions are review, chargeback and reverse. The latter two are disabled in production. Provider callbacks are internal to the mock. No external webhook accepts client-submitted money.

The worker polls PostgreSQL. Each payment request and scheduled deadline has an outbox record in its originating transaction. Publication and business completion have separate markers. Recovery scans attempts and timers directly, including work missed before outbox publication. A provider lease expires after one minute. An unknown outcome waits for a persisted provider result. Failed payouts, failed refunds and unresolved discrepancies require operator review. Acknowledgment does not retry or fabricate an outcome. Tests inject failure and unsafe conditions, with safe conditions as the worker default.
