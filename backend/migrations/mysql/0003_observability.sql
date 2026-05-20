-- Flagstone observability migration (MySQL 8+).
-- Adds per-variant rollup table and a downsampled exposures table. The
-- `variant` rollup column on the existing `flag_eval_stats` is constrained to
-- VARCHAR(64) so it can participate in the primary key if a follow-up
-- migration ever extends it; for now the PK is unchanged.

ALTER TABLE flag_eval_stats ADD COLUMN variant VARCHAR(64) NOT NULL DEFAULT '';

CREATE TABLE flag_eval_variant_stats (
    flag_id           VARCHAR(36) NOT NULL,
    environment_id    VARCHAR(36) NOT NULL,
    day               VARCHAR(10) NOT NULL,
    variant           VARCHAR(64) NOT NULL,
    count             BIGINT NOT NULL DEFAULT 0,
    last_evaluated_at VARCHAR(40) NOT NULL,
    PRIMARY KEY (flag_id, environment_id, day, variant),
    INDEX idx_fevs_flag_day (flag_id, day),
    INDEX idx_fevs_env_day (environment_id, day)
);

CREATE TABLE exposure_samples (
    id                VARCHAR(36) NOT NULL PRIMARY KEY,
    flag_id           VARCHAR(36) NOT NULL,
    environment_id    VARCHAR(36) NOT NULL,
    variant           VARCHAR(64) NOT NULL,
    context_hash      VARCHAR(128) NOT NULL,
    reason_kind       VARCHAR(64),
    rule_id           VARCHAR(64),
    evaluated_at      VARCHAR(40) NOT NULL,
    INDEX idx_exposure_flag (flag_id, evaluated_at),
    INDEX idx_exposure_env (environment_id, evaluated_at)
);
