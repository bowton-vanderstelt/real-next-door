# Simulated money

Use integer cents and explicit currency. One-off approved terms and accepted occurrences require captured prepayment before start. Saved methods do not prove funding. Payment progresses from unfunded through pending authorization, action required or failure, authorized, captured, then release or pending full or partial refund. Keep payment version independent. Funded reschedules preserve one capture. Never reprice a funded job, including after weather corrections. Cancel and refund before a separately approved replacement.

Each immutable transaction header carries a unique operation ID and idempotency key. Deduplicate webhook receipts. Balance debits and credits per currency before posting. Capture debits processor clearing and credits job payment liability. Release debits liability and credits worker payable and platform revenue. Refund the remainder through pending refund and refund clearing. Neither refunds nor awards exceed capture and their sum cannot exceed funded gross.

|Scenario|Expected|
|---|---|
|$50 completed|$45 worker, $5 revenue|
|$50 pre-start cancellation|$50 refund, $0 fee|
|$20 award on $50|$18 worker, $2 fee, $30 refund|
|$50 rescheduled|exactly one $50 capture|
|duplicate withdrawal|one success|
|105 cents awarded|11 cents fee using floor((gross + 5) / 10)|

At completion race the 48h release against dispute atomically. Open dispute enters review with reminders at 24/48h and 72h SLA. One admin settlement service records evidence, reason, gross award and terminal decision. After start only dispute settlement may refund.

Reserve available balance under lock, persist withdrawal ID, call mock provider idempotently outside transaction. Finalize or reverse on authoritative result. Connected transfer debits worker payable and credits clearing. Track bank payout separately. Reconcile uncertain outcomes before retry. Track processor fees, pending withdrawals, failed transfers and refunds separately. Chargebacks debit chargeback clearing and credit processor clearing. Absorb credited earnings as platform loss, protect worker from late failure. Reverse by linked opposite postings only. Record reconciliation differences for admin review.

Before live use obtain explicit Stripe and qualified review of marketplace support, legal provider, age eligibility, connected account ownership, tax identity and reportable recipient, guardians representing multiple children, authority changes, refunds, chargebacks, losses and negative balances. No live credentials or payouts.
