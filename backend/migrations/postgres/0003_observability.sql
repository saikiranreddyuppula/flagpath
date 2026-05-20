-- Flagstone observability migration (PostgreSQL).
-- Adds per-variant rollup table and a downsampled exposures table. All
-- timestamp-typed columns are stored as TEXT (ISO-8601 UTC) for sqlx::Any
-- portability (matches the rest of the schema).

ALTER TABLE flag_eval_stats ADD COLUMN variant TEXT NOT NULL DEFAULT '';

CREATE TABLE flag_eval_variant_stats (
    flag_id           TEXT NOT NULL,
    environment_id    TEXT NOT NULL,
    day               TEXT NOT NULL,
    variant           TEXT NOT NULL,
    count             BIGINT NOT NULL DEFAULT 0,
    last_evaluated_at TEXT NOT NULL,
    PRIMARY KEY (flag_id, environment_id, day, variant)
);

CREATE INDEX idx_fevs_flag_day ON flag_eval_variant_stats(flag_id, day);
CREATE INDEX idx_fevs_env_day ON flag_eval_variant_stats(environment_id, day);

CREATE TABLE exposure_samples (
    id                TEXT PRIMARY KEY,
    flag_id           TEXT NOT NULL,
    environment_id    TEXT NOT NULL,
    variant           TEXT NOT NULL,
    context_hash      TEXT NOT NULL,
    reason_kind       TEXT,
    rule_id           TEXT,
    evaluated_at      TEXT NOT NULL
);

CREATE INDEX idx_exposure_flag ON exposure_samples(flag_id, evaluated_at);
CREATE INDEX idx_exposure_env ON exposure_samples(environment_id, evaluated_at);
