# Migration review

Use packages/db/NNNN_description.sql in ascending order. Register each file in the migration runner. Never rewrite applied SQL. Record each successful migration under transaction advisory lock. Review constraints, dependency order, locks, privacy, data backfill, rollback via forward repair, and Drizzle mapping before approval. Test on empty and previously migrated isolated PostGIS databases. Preserve immutable audit and ledger history.

The v1 inventory had 41 tables. Add future entities incrementally after contract review. Sprint 0 seeds fictional fixtures only. Reset restores mutable demo tables and retains append-only audit records. No prototype balances or records cross over.
