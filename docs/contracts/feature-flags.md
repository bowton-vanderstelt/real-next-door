# Simulation boundary

Andrea authorized Sprint 0 on feat/sprint-0-foundation in real-next-door only. Fetch missing origin/main and verify the approved baseline 6e5ba30 before branching. Feature pushes and review PRs only. Never push main or merge.

Startup rejects any value except false for REAL_MINORS_ENABLED, REAL_ADDRESSES_ENABLED, PUBLIC_SIGNUP_ENABLED and LIVE_PAYMENTS_ENABLED (absent means locked). APP_ENV and DATABASE_URL are required. No real identities, addresses or provider secrets. Only development, test and demo may use role switching, reset, simulation or time controls. Reset and simulation require the specifically named and marked local database. Only local Compose bootstrap or isolated CI provisions this marker.

DB flags default off and control only feed, Faves, moderated free text, SMS, weather enrollment, backup broadcast and advanced search. Disable new usage and resolve existing accepted commitments through normal funding, safety, cancellation and settlement rules. Never disable authorization, consent, privacy, financial integrity, agreements, age/category policy, blocking or suspension.
