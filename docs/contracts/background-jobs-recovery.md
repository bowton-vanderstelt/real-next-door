# Outbox recovery

Write events with stable operation IDs in the same PostgreSQL transaction as changes. Rollback publishes nothing. Scan due undelivered events in due-time and ID order, taking up to 100 with row locks and SKIP LOCKED. In Sprint 0 a demo.seed effect inserts one audit record per ID and delivery progress commits with it. A crash before commit releases locks and permits replay. Restart the worker after fixing unknown event types. Replaying the same seed ID preserves its original audit record.

For future external operations claim with expiring leases, use provider idempotency keys, reconcile ambiguous results and retry with bounded backoff and an operator queue. Rebuild lost queue work from PostgreSQL. The API and worker share transitions. Test with an injected date and run equal-time tasks in insertion order under FakeClock.
