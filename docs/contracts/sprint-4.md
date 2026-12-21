# Sprint 4 task contracts

Each column describes a separate task. Sprint 3 manual settlement, role-bound approvals, the simulation locks and synthetic data remain authoritative across all four.

| Contract | Guardian hub | Trust and safety | In-app delivery | Realtime conversation |
|---|---|---|---|---|
| Objective | Intervene across linked children | Resolve concerns without losing evidence | Deliver safe durable alerts | Withdraw live access promptly |
| Existing behavior to preserve | Designated approvals, withdrawal and consent history | Pair blocks, single settlement, reports | Transactional outbox | Preset replies and role labels |
| Explicit scope | Limits, category approval, history, authority pause, frozen work | Review queue, decisions, suspension, block management | Inbox, read state, preferences, Denver quiet hours | Socket.IO invalidation, receipts, optional human review |
| Out-of-scope work | Subscription queues, real addresses | Uploads, external enforcement | External channels and deadlines | Attachments and public chat |
| Schema changes | Extend policies, authority evidence and job freeze | Retain decisions and block provenance | Preferences, deliveries and notifications | Read markers and review submissions |
| Required authorization rules | Verified linked adult, designated for grants, independent admin for recovery | Party reports, neighborhood nonparty admin resolves | Only current recipient, recheck access | Active session, party, current consent, no block or hide |
| State-transition preconditions | Pause removes consent, explicit regrant after resolution | Resolve once, unblock only own restriction | Pending event, valid audience, outside quiet hours | Active conversation and flag for submission and approval |
| Required success cases | Stop working jobs and refund unresolved holds at start | Retain evidence after hiding | Recover replay without duplicate | Guardian intervention clears chat |
| Required failure cases | Reject stale limits and disputed grants | Refuse unauthorized moderation | Suppress stale alerts | Reject disabled text and revoked reads |
| Concurrency and retry behavior | Serialize under existing write lock, version policy | UUID receipt and immutable records | Unique event and recipient, retry failed delivery | Reauthorize each refresh, HTTP commands retain receipts |
| Verification commands | pnpm test:integration | pnpm test:integration | pnpm test:integration | pnpm test:e2e |
| Expected evidence of completion | Database history and ledger assertions | Decisions and retained snapshots | Delivery state and unique inbox rows | Browser socket events and axe results |

Changes to Sprint 3 contracts

- A funded pre-start hold now expires at the Denver service time. The worker uses the original refund operation. Unfunded proposals close on consent loss. Earned balances and protected report and cancellation paths remain available.
- A designated guardian approves categories as a standing whitelist for offerings. Scope can narrow the verified neighborhood to no discovery. Future capacity limits are stored only. No future assignment engine runs here.
- Conversation updates use an authenticated invalidation channel. Clients reload private, uncached cards under current authority. Only preset messages are immediate. Optional text requires independent human approval before publication. Never submit real personal data. No attachment endpoint is authorized.
- Outbox delivery uses PostgreSQL alone. Generic alerts omit addresses, message bodies and location. Delivery timing never extends a deadline.

## Operations and privacy

The worker checks frozen jobs once per cycle. Regranting consent does not silently reactivate frozen work. Cancel and repost for new approval. Authority disputes freeze grants and withdrawals pending independent review of the simulated link evidence. Removing a block requires the original actor and any relevant active link. It never reinstates a canceled job. If a blocking guardian loses their link, leave the block in force pending safety review.

POST /api/safety uses the existing session, origin and UUID receipt requirements. The strict schemas in apps/api/safety.ts cover limits, authority cases, preferences, reads, unblock, resume and text review. GET /api/me returns the role-filtered hub and work queues. GET /api/jobs/:id uses that same projection. No exact address is collected or returned, even after funding. A read receipt covers messages through the selected sequence and advances monotonically.

For a local simulation, set the free_text row in feature_flags to true only when a moderator is available. New submissions are visible only to an independent local admin until approved. Approval rechecks the flag and both parties' access. Review the whole conversation for split contact details and unsafe requests. Rejection retains the original submission. Turning the flag off stops submissions and approval while leaving reviewed history intact. Moderation, guardian controls and preset chat require no flag.

The API serves Socket.IO over WebSocket on API_PORT locally. A hosted installation needs a same-origin proxy for /socket.io/ and a configured WEB_ORIGIN. Live invalidation assumes one API process. The session is checked at connection, after mutations and periodically for expiry. Protected reads reauthorize independently. Inbox delivery uses one-minute retries and recipient-specific receipts. New outbox payloads and terms snapshots are JSON objects. Prior string-encoded history is preserved and no past alerts are replayed on migration.
