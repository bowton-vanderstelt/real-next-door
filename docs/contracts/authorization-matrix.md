# Command authorization

Authenticate each call. Bind the active role to the resource, check current verified membership, suspension, consent and pair blocks for participation. Full eligibility includes age, category, equipment, skill, neighborhood, time, school, availability and capacity. Deny by default. Preserve protected safety reporting and financial resolution after suspension.

|Command|Authorized actor and resource check|
|---|---|
|verify|applicant for own membership|
|approve, pause, resume, rule|admin in scope, platform restrictions prevail|
|resolveReport, hide|assigned moderator with retained evidence|
|consent, allow|verified designated guardian of this worker, any active linked guardian may intervene or revoke|
|read|authorized viewer of own thread or alerts|
|post, invite|owning homeowner, verified service address, eligible invitee|
|apply, accept|eligible worker for open listing or current invitation|
|decline|invited worker or reviewing guardian|
|offer, agree, reschedule|eligible agreement party in exact voting capacity and revision|
|message|current participant or linked guardian during permitted states, presets initially|
|pay|owning homeowner on approved eligible terms, provider confirms capture|
|start, finish|assigned worker, start rechecks full eligibility and safety, permit protected stop|
|dispute, cancel|party or linked guardian, enforce job stage|
|release|owner or deadline worker after checking no dispute|
|settle|authorized dispute admin only|
|withdraw|authorized guardian of balance owner, verify authority again before transfer|
|review|completed job party once|
|report, block|affected participant or linked guardian via protected channel|
|subscribe, edit, pause subscription, skip, manual trigger|owning homeowner, reapprove new terms|
|dispatch, retry, expire|internal worker with matching occurrence and deadline|
|claim offer|named worker under atomic dispatch checks|

For every write validate a strict command schema (resource ID, command-specific fields, idempotency key, expected lifecycle version and applicable terms revision). Reject key reuse with changed input. Reauthorize retries before returning a filtered result (ID, status, version, revision). Conditional updates, votes, ledger changes, reservations, audit and durable notifications commit together. Notify affected parties and guardians without private content. Chat sequence and payment versions are independent. Never log private addresses. Require origin, CSRF, cookie, content type and size tests at HTTP level.
