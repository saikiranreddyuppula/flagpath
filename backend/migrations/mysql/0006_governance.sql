-- Governance: stale flag detection metadata. Stored as VARCHAR(40) RFC3339
-- strings to match the rest of the schema.

ALTER TABLE flags ADD COLUMN stale_since VARCHAR(40) NULL;
ALTER TABLE flags ADD COLUMN last_evaluated_at VARCHAR(40) NULL;
