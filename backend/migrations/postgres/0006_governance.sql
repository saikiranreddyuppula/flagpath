-- Governance: stale flag detection metadata. Timestamps stored as TEXT
-- (RFC3339) for parity with the rest of the schema and sqlx::Any portability.

ALTER TABLE flags ADD COLUMN stale_since TEXT NULL;
ALTER TABLE flags ADD COLUMN last_evaluated_at TEXT NULL;
