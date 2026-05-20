-- Flagstone experimentation tables (SQLite).
-- Auto-graduating rollouts piggy-back on `scheduled_rollouts` with a new
-- `action = 'graduate_rollout'` value, so no schema change is needed there.
-- Mutex groups and conversion-event ingestion get their own tables below.

CREATE TABLE experiment_groups (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    key                 TEXT NOT NULL,
    name                TEXT NOT NULL,
    description         TEXT,
    traffic_percent     INTEGER NOT NULL DEFAULT 100,
    created_at          TEXT NOT NULL,
    UNIQUE(project_id, key)
);

CREATE TABLE experiment_group_flags (
    group_id            TEXT NOT NULL REFERENCES experiment_groups(id) ON DELETE CASCADE,
    flag_id             TEXT NOT NULL REFERENCES flags(id) ON DELETE CASCADE,
    slice_start         INTEGER NOT NULL,
    slice_end           INTEGER NOT NULL,
    variant             TEXT,
    PRIMARY KEY (group_id, flag_id)
);

CREATE TABLE conversion_events (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL,
    environment_id      TEXT NOT NULL,
    flag_id             TEXT NOT NULL,
    event_name          TEXT NOT NULL,
    context_hash        TEXT NOT NULL,
    variant_seen        TEXT,
    received_at         TEXT NOT NULL
);

CREATE INDEX idx_conv_event_flag ON conversion_events(flag_id, received_at);
CREATE INDEX idx_conv_event_name ON conversion_events(flag_id, event_name, received_at);
CREATE INDEX idx_exp_group_flag ON experiment_group_flags(flag_id);
