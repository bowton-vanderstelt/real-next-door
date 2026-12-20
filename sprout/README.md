# BowTon Jobs

Small jobs. Big opportunities.

Local prototype for Phases 1–6. Use fictional aliases and throwaway passwords only.
Never expose the server to a network. Anyone with local access can switch to any
seeded role including the limited admin preview. Demo profile edits are shared.

## Run

From the repository root with Python 3.9+ and SQLite support

```sh
cd sprout
python3 -m unittest -v
python3 server.py
```

Open http://127.0.0.1:8042/ and choose Explore all four demos.
Switch demo replaces your current session. Log in again to return to a custom
account. Sign-up assigns the fictional name River. Use Profile to change avatar,
availability and preferred task. Stop the server with Ctrl+C.
PORT and SPROUT_DB override the port and database path. No external packages
or credentials needed. The ignored local.db persists between runs.

## Try the marketplace

1. Choose Find Work. Maya has a Saturday watering request. Accept it.
2. Switch demo → Guardian. Allow the conversation. Try the preset replies.
3. Propose a future Saturday and a whole-dollar price as Worker or Homeowner.
   The proposer counts as one vote. The other party and Guardian must agree.
   Without a new proposal all three must approve the original terms.
4. Homeowner simulates prepayment. The calendar now shows the job.
   A time change resets approvals and preserves the prepaid amount.
5. Worker simulates starting and finishing. Homeowner confirms and reviews.
   A $50 job gives $45 to the worker and $5 in simulated commission.
   Guardian can simulate withdrawing available earnings.
6. For another run use Homeowner → Post a Job. Choose Watering on Saturday.
   Invite Maya (Worker), Leo or Ari. Declines reopen selection.
   Cancel before starting for a full refund with no fee. After starting,
   open a dispute. Admin → Disputes sets the gross award, the remainder
   is refunded and only the award incurs a commission.
7. Custom accounts request verification. Demo Admin → Users approves
   membership. New worker accounts link to fictional guardian Alex.
   Guardian must enable consent before matching. Never use real identities.

## Implementation

- Phase 1 provides the illustrated responsive site, role menus, login and
  editable preset profiles. Branding lives in public/app.js and index.html.
- Phase 2 adds one demo neighborhood, simulated verification, skill and day
  matching, age filters, sorting, invitations and acceptance.
- Phase 3 adds guardian-visible preset chat and price/time approvals.
  The client polls every five seconds while visible, pausing refresh during
  editing. Switching demos replaces the current session across browser tabs.
- Phase 4 adds activity, calendars, job progress, confirmations and reviews.
- Phase 5 uses integer cents, status checks, version checks and SQLite
  transactions for a fictional ledger. Withdrawals settle immediately.
- Phase 6 includes demo suspensions, category switches, age thresholds,
  report review, blocking, content removal, disputes and aggregate counts.
- server.py runs 001.sql and 002.sql on startup. market.py enforces actions
  and filters responses. Jobs are versioned JSON records. The events table
  tracks financial actions and activity. The nine Python tests exercise
  authentication, permissions, matching, membership, payout, refund,
  dispute and rescheduling paths. They use isolated in-memory data.

## Launch blockers and remaining work

Keep this on loopback. Local demo switching includes admin access. Membership
and guardian checks are fictional. Age defaults, skill choices and thresholds
are test fixtures without legal significance. All live categories are off.
No external services, payment credentials or real transfers are used.

- Review Colorado and federal youth work rules, child privacy including
  under-13 requirements, consent, insurance and marketplace obligations
  with qualified reviewers. Verify provider eligibility and payout paths
  before implementing any live integration.
- Replace demo access with verified identity, independent guardian linking,
  address and boundary verification, qualification checks and least-privilege
  moderation. Implement account recovery, TLS, secure cookies, rate limiting,
  retention policies, production migrations and independent security testing.
- Task details, replies and reviews use preset choices. Free text, photos,
  secure upload scanning, advanced calendar reminders and external alerts
  remain future work. Matching uses day groups and one skill per worker.
- Before any real use add dispute deadlines, protection against withheld
  payments, provider-managed payments and payouts, reconciliation, durable
  idempotency and independent audit trails. No real escrow is provided.
