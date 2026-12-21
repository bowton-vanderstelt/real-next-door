# Sprint 9 release contracts

The offline contract adds only public assets. Navigation is shared across routes. Both browser projects start with independent synthetic data. The worker still treats PostgreSQL as authoritative. No schema, authorization, financial, eligibility or live capability changes.

|Field|PWA|Accessibility and navigation|Release images|Recovery|
|---|---|---|---|---|
|Objective|Safe offline entry|Four roles on two widths|Repeatable simulation|Replay after interruption|
|Preserve|Private no-store|Existing workflows|Deployment guards|One effect per event|
|Scope|Manifest, static shell|Keyboard, axe, responsive tabs|Web, API, worker|Outbox|
|Excluded|Private offline use|New roles|Deployment|External delivery|
|Schema|None|None|None|None|
|Authority|Public assets only|Current session|No live keys|Isolated test DB|
|Preconditions|Secure context|Fresh demo per project|Pinned runtime|Committed event|
|Success|Offline shell|Visible focus and reachable controls|Non-root processes|One audit effect|
|Failure|Private calls fail offline|Overflow or axe violations fail tests|Live flags rejected|Duplicate replay harmless|
|Retry|Replace owned cache|Respect login cooldown|Rebuild from lockfile|Reconnect before drain|
|Verify|Playwright offline|Both Playwright projects|Docker build per target|pnpm test:integration|
|Evidence|Cache inventory|Browser reports|Image IDs|Audit count|

## Audit record

Desktop runs at 1440×960 and mobile at 375×812. The health check also covers 1280 and 375 widths. Each project exercises the guardian and catalog forms, one-off jobs, intervention, financial review, recurring and weather controls, the four community roles, alerts and the offline screen. Axe checks accessible names, structure and contrast. The keyboard check follows the skip link to the workspace, enters Neighborhood and measures the tab targets. Shared controls have a minimum 44 CSS pixel width and height. The bottom bar reserves scroll clearance and safe-area space.

Private media loads directly through the permission-checked API. Avoid routing those bytes through a shared image optimizer. The weather rail clears on account, role and authority changes. The cache is an explicit three-item public allowlist. Test offline mode after an authenticated network visit and repeat after changing the offline shell.
