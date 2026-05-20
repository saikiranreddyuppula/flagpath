-- Governance: stale flag detection metadata.
-- `stale_since`: ISO timestamp the flag was first detected as stale. NULL = fresh.
-- `last_evaluated_at`: denormalised from flag_eval_stats, updated by the stale
-- detection background task once an hour.

ALTER TABLE flags ADD COLUMN stale_since TEXT;
ALTER TABLE flags ADD COLUMN last_evaluated_at TEXT;
