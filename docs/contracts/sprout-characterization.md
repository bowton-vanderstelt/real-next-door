# Reference at 6e5ba30

SQLite has 11 tables. 001 creates neighborhoods, accounts, guardians and sessions. 002 adds rules, members, jobs, events, reports, seen and blocks.

28 operations across three groups

- verify, approve, pause, resume, rule, resolveReport, hide
- consent, withdraw, read
- post, invite, accept, decline, allow, offer, agree, message, pay, start, finish, dispute, release, settle, cancel, review, report, block

Nine scenarios are test_roles and test_account in test_app.py plus test_payment, test_refund, test_dispute, test_matching, test_post, test_reschedule and test_membership in test_market.py. Direct mocked App.action calls leave HTTP protections untested.

market.py mixes persistence, policy, matching and serialization. Single HTTPServer and SQLite serialize version checks. Replace with conditional updates and independent lifecycle, terms, chat and payment versions. Proposer votes automatically. Known defect for Sprint 3 at lines 137–143 allows worker and two guardians to schedule a prepaid revision without homeowner. Require exact roles and revision.

eligible checks worker role, memberships, consent, category, age, skill, blocks, day group and future date for matching, invitation, acceptance, allow, agreement and payment. Messages check caller, participation, state, blocks, consent and presets. Guardians can send. Start omits service time, skill, availability and curfew. Tests start future work immediately. Blocking disputes Working and Confirm completion only, leaving prepaid Scheduled intact.

One invitation, locked funded price without top-ups, preset reviews, immediate simulated guardian withdrawal. Hiding clears visible chat, review and stars. Preserve moderation evidence instead. Events are append-only by convention. Negative worker IDs, default age 14, guardian 3, neighborhood 1 and fictional verification and suspension stay confined to the prototype. Preserve behavior through fresh fixtures and financial examples, with explicit safety corrections.
