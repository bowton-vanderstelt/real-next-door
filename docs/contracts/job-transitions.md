# Job contract

Sprint 2 composes drafts in memory only. Persist jobs in Sprint 3. These are future rules, with the transition data in packages/domain. Every command uses the authorization matrix.

|Current|Command and precondition|Result|
|---|---|---|
|Posted|invite eligible candidate|Requested|
|Requested|accept current invitation or decline last candidate|Guardian review or Posted|
|Guardian review|designated guardian allows contact or declines|Negotiating or Posted|
|Negotiating|offer replaces current proposal, proposer signs their role|Negotiating|
|Negotiating|agree completes all three roles on current revision|Awaiting payment or Scheduled if funded|
|Negotiating|restore on reschedule timeout with valid funded original|Scheduled, otherwise cancel|
|Awaiting payment|new offer before funding or confirmed capture for approved terms|Negotiating or Scheduled|
|Scheduled|reschedule with same gross or start within window with current eligibility, funding, curfew and safe conditions|Negotiating or Working|
|Working|finish, or dispute on block, abandonment or revoked consent after safe stop|Confirm completion or Disputed|
|Confirm completion|confirm or 48h timeout without dispute, competing with dispute or block|Paid or Disputed|
|Disputed|single admin settlement with funded gross award or zero|Paid or Refunded|
|Paid|one review per eligible participant|terminal|
|Refunded|no further transitions|terminal|
|Canceled|no further transitions|terminal|

Before start, cancellation returns all captured funds with zero fee (Refunded), otherwise Canceled. Expire unfunded jobs by deadline or service start. Freeze on consent loss and refund if unresolved by start. Block, unsafe conditions or invalid original terms force cancellation. After start, route safety stops through dispute. Flag no-show after the agreed grace period and offer fallback or refund. Never silently replace a worker.

Immutable job_terms records job, revision, participants, price in cents, currency, pricing model, scope, add-ons, private verified address reference, start, end, duration, service mode, cancellation terms, commission rate and rounding, required roles, designated guardian, self-dealing result, subscription ID and revision, occurrence ID, measurement and revision, operator and pricing revision where applicable. Subscription snapshots add cadence or metric, threshold, window, reset, fallback, cap and season. Preserve snapshots after listing deletion. Validate positive bounded price, end after start, assignment references and currency.
