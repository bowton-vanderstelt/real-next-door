# Sprout

Small jobs. Big opportunities.

Local Phase 1 prototype. Use fictional aliases and throwaway passwords only.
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

## Implemented

- Responsive public page, original SVG, FAQs, role navigation and four homepages.
  Change brand and tagline in public/app.js and title in public/index.html.
- Python serves an explicit file list and same-origin JSON endpoints.
  001.sql initializes neighborhoods, accounts, guardian links and sessions.
  Salted PBKDF2 passwords, eight-hour HttpOnly sessions, server-side profile
  ownership and restricted role fields. Tests use an in-memory database.
- Profile changes, guardian links and admin account count use SQLite.
  All marketplace activity, membership badges and financial figures are
  illustrations. No matching, notifications, job actions or transfers occur.

## Remaining work

1. Finish profile details and production authentication. Remove demo access,
   provision admins separately, enforce TLS, secure cookies, rate limits,
   retention controls, recovery and audited authorization. Test in browsers
   and with assistive technology.
2. Verify membership and guardian consent. Build listings and matching.
   Keep all work blocked pending Colorado and federal youth labor review.
3. Add supervised messaging, reporting, safe uploads, terms and scheduling.
4. Track job state, reviews and notifications.
5. Simulate a transaction ledger, 10% fees, refunds, disputes and withdrawals.
6. Add administration, moderation and security tests. Before any launch
   review under-13 privacy, parental consent, marketplace obligations and
   payment provider eligibility with qualified reviewers. No real data,
   public deployment or live payments without explicit approval.
