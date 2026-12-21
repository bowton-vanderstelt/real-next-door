# Sprint 8 contracts

|Field|Neighborhood and discovery|Weather|Delivery|Media|
|---|---|---|---|---|
|Objective|Find and endorse eligible services|Explain conditions|Inspect simulated alerts|Moderate private uploads|
|Existing behavior to preserve|Consent, membership, blocks|Immutable weather evidence|Outbox, quiet hours and deadlines|Job participant authorization|
|Explicit scope|Feed, comments, reactions, Faves, full-text and saved queries|Page and tracker|Push, email and SMS|Profile, offering, feed, proof|
|Out-of-scope work|Public signup|Live feeds|Real contacts|Offline caching|
|Schema changes|Posts, reactions, reports, Faves and searches|Read existing episodes|Channel keys, subscriptions and receipts|Private asset and review state|
|Required authorization rules|Active verified neighbors and current worker consent|Current neighborhood and own thresholds|Recipient chooses channels, admin controls SMS|Owner submits, independent admin reviews|
|State-transition preconditions|Current visibility before read or write|Approved revision|Committed event and current permission|Decode and normalize before quarantine|
|Required success cases|Scoped results and moderation|Episode and fallback display|One capture per channel|Approved image visible to authorized viewers|
|Required failure cases|Hidden, blocked or revoked author|No private locations|Production SMS refused|Wrong MIME, oversized or unapproved data|
|Concurrency and retry behavior|Command receipt and unique keys|Read-only snapshots|Row lock and unique channel capture|One terminal review per asset|
|Verification commands|pnpm test:integration|pnpm test:e2e|pnpm test:integration|pnpm test and pnpm test:e2e|
|Expected evidence of completion|Privacy and revocation tests|Axe scans|Delivery inspection|Quarantine and metadata tests|

## Changes from Sprint 7

- Structured feed and comment choices keep location and personal information out of text. Search runs on authorized records. Saved queries use catalog vocabulary and store no results. Safety reports preserve evidence. Hiding a parent hides its replies and attachments.
- Each event and recipient can now have one delivery per channel. The existing inbox represents in-app only. Other channels receive a fixed generic message. The database capture is authoritative. Optional Mailpit mirroring stays on loopback. SMS requires both a non-production environment and an explicit flag.
- Private normalized images are quarantined until human review for safety and visible location clues. No user filenames, original bytes or public object URLs. PostgreSQL retains a private local copy when the optional private MinIO mirror is unavailable. Every read checks current permissions.
- Neighborhood weather reads use existing measurements and evaluations. No new dispatch or billing rules.
