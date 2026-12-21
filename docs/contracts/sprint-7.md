# Sprint 7 task contracts

The Sprint 6 shared assignment transaction remains authoritative. Weather adds a different occurrence key, an approved measurement rule, a frozen observation snapshot and an independent safety veto. All amounts remain simulated. No external provider qualifies for automatic dispatch under the [feasibility decision](weather-feasibility.md).

|Contract|Measurements|Episode and agreement|Dispatch|Replay and verification|
|---|---|---|---|---|
|Objective|Reliable interval totals|One visit per crossing episode|Safe funded assignment|Reproduce a storm|
|Existing behavior to preserve|Deployment locks|Three role votes|Reservations and recovery|Login limits and privacy|
|Explicit scope|Station fixtures, revisions and coverage|Rule, reset, cooldown and corrections|Manual and automatic offers|CLI, role views and inbox|
|Out-of-scope work|Live ingestion|Forecast dispatch|Real funds|Full dashboard and external alerts|
|Schema changes|Stations and observations|Episodes, evaluation history and occurrence key|Snapshot and safety state|Reuse outbox|
|Required authorization rules|Local demo and admin|Designated guardian and worker approve owner terms|Candidate only, fresh broadcast authority|Owner confirms missing data, admin replays|
|State-transition preconditions|Complete qualified single-station window|Approved active series and valid service day|Current crossing, safe hours, capacity and cap|Marked demo DB and deployment guard|
|Required success cases|Deduplicate and aggregate|Threshold equality, dry reset and late correction|Capture freezes accepted terms|Both inboxes and axe|
|Required failure cases|Missing, overlapping and modeled readings|No second visit or silent repricing|Reject unsafe starts and excess claims|Production denial|
|Concurrency and retry behavior|Unique source revision|Subscription and episode uniqueness|Shared lock and transaction outbox|Idempotent fixture polls|
|Verification commands|pnpm test|pnpm test:integration|pnpm test:integration|pnpm test:e2e and pnpm build|
|Expected evidence of completion|Cases 16–18|Cases 19–20|Cases 21–26 and ledger balances|Browser results and CI|

Simulation rules use fixed-price outdoor offerings and the first eligible weekend slot in the approved season. The station clock follows replayed intervals. Service and response clocks follow the shared Denver scheduler. Six fully observed dry hours reset an episode. A missing interval cannot prove a reset. Manual confirmation attests actual conditions when observations are incomplete, never a forecast. A correction withdraws an unaccepted crossing that no longer qualifies. Accepted jobs retain their evidence, price and financial lifecycle. Safety can still prevent start.
