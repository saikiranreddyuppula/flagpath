-- Flagstone initial schema (PostgreSQL).
-- All ids are TEXT (UUID v4 string). JSON-shaped columns are stored as TEXT for
-- portability with sqlx::Any (the application layer (de)serialises). Timestamps
-- are stored as TEXT (ISO-8601 UTC) for the same reason — sqlx::Any does not
-- decode TIMESTAMPTZ to chrono::DateTime via the Any driver. The backend
-- formats and parses RFC3339 in Rust.

CREATE TABLE users (
    id                     TEXT PRIMARY KEY,
    email                  TEXT NOT NULL UNIQUE,
    password_hash          TEXT NOT NULL,
    password_version       INTEGER NOT NULL DEFAULT 0,
    must_change_password   BOOLEAN NOT NULL DEFAULT FALSE,
    name                   TEXT,
    theme                  TEXT NOT NULL DEFAULT 'system',
    role                   TEXT NOT NULL DEFAULT 'member',
    created_at             TEXT NOT NULL,
    last_login_at          TEXT
);

CREATE TABLE projects (
    id           TEXT PRIMARY KEY,
    key          TEXT NOT NULL UNIQUE,
    name         TEXT NOT NULL,
    description  TEXT,
    created_at   TEXT NOT NULL
);

CREATE TABLE environments (
    id                TEXT PRIMARY KEY,
    project_id        TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    key               TEXT NOT NULL,
    name              TEXT NOT NULL,
    color             TEXT NOT NULL DEFAULT '#94a3b8',
    require_approval  BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order        INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL,
    UNIQUE (project_id, key)
);

CREATE TABLE flags (
    id               TEXT PRIMARY KEY,
    project_id       TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    key              TEXT NOT NULL,
    name             TEXT NOT NULL,
    description      TEXT,
    kind             TEXT NOT NULL,
    variants         TEXT NOT NULL DEFAULT '{}',
    default_variant  TEXT NOT NULL,
    tags             TEXT NOT NULL DEFAULT '[]',
    prerequisites    TEXT NOT NULL DEFAULT '[]',
    archived         BOOLEAN NOT NULL DEFAULT FALSE,
    client_visible   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    UNIQUE (project_id, key)
);

CREATE TABLE flag_states (
    flag_id                   TEXT NOT NULL REFERENCES flags(id) ON DELETE CASCADE,
    environment_id            TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    enabled                   BOOLEAN NOT NULL DEFAULT FALSE,
    default_variant_override  TEXT,
    rules                     TEXT NOT NULL DEFAULT '[]',
    updated_at                TEXT NOT NULL,
    PRIMARY KEY (flag_id, environment_id)
);

CREATE TABLE segments (
    id           TEXT PRIMARY KEY,
    project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    key          TEXT NOT NULL,
    name         TEXT NOT NULL,
    description  TEXT,
    conditions   TEXT NOT NULL DEFAULT '[]',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    UNIQUE (project_id, key)
);

CREATE TABLE api_keys (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    environment_id  TEXT REFERENCES environments(id) ON DELETE CASCADE,
    kind            TEXT NOT NULL,
    key_prefix      TEXT NOT NULL,
    key_last4       TEXT NOT NULL,
    key_hash        TEXT NOT NULL,
    name            TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    last_used_at    TEXT
);

CREATE INDEX idx_api_keys_prefix ON api_keys(key_prefix);
CREATE INDEX idx_api_keys_project ON api_keys(project_id);

CREATE TABLE audit_log (
    id              TEXT PRIMARY KEY,
    actor_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
    action          TEXT NOT NULL,
    resource_type   TEXT NOT NULL,
    resource_id     TEXT,
    project_id      TEXT,
    environment_id  TEXT,
    payload         TEXT NOT NULL DEFAULT '{}',
    created_at      TEXT NOT NULL
);

CREATE INDEX idx_audit_created_at ON audit_log(created_at);
CREATE INDEX idx_audit_resource ON audit_log(resource_type, resource_id);
CREATE INDEX idx_audit_actor ON audit_log(actor_user_id);

CREATE TABLE pending_changes (
    id                    TEXT PRIMARY KEY,
    flag_id               TEXT NOT NULL REFERENCES flags(id) ON DELETE CASCADE,
    environment_id        TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    requested_by_user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action                TEXT NOT NULL,
    payload               TEXT NOT NULL DEFAULT '{}',
    before_payload        TEXT NOT NULL DEFAULT '{}',
    status                TEXT NOT NULL DEFAULT 'pending',
    reviewer_user_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at           TEXT,
    reject_reason         TEXT,
    applied_at            TEXT,
    created_at            TEXT NOT NULL
);

CREATE INDEX idx_pending_env_status ON pending_changes(environment_id, status);

CREATE TABLE scheduled_rollouts (
    id                  TEXT PRIMARY KEY,
    flag_id             TEXT NOT NULL REFERENCES flags(id) ON DELETE CASCADE,
    environment_id      TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    scheduled_for       TEXT NOT NULL,
    action              TEXT NOT NULL,
    payload             TEXT NOT NULL DEFAULT '{}',
    created_by_user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status              TEXT NOT NULL DEFAULT 'pending',
    fired_at            TEXT,
    error               TEXT,
    created_at          TEXT NOT NULL
);

CREATE INDEX idx_sched_status_for ON scheduled_rollouts(status, scheduled_for);

CREATE TABLE webhooks (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT REFERENCES projects(id) ON DELETE CASCADE,
    url                 TEXT NOT NULL,
    secret              TEXT,
    events              TEXT NOT NULL DEFAULT '[]',
    enabled             BOOLEAN NOT NULL DEFAULT TRUE,
    last_error          TEXT,
    last_delivered_at   TEXT,
    created_at          TEXT NOT NULL
);

CREATE TABLE webhook_deliveries (
    id           TEXT PRIMARY KEY,
    webhook_id   TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event        TEXT NOT NULL,
    payload      TEXT NOT NULL DEFAULT '{}',
    status_code  INTEGER,
    response_body TEXT,
    attempt      INTEGER NOT NULL DEFAULT 0,
    succeeded    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at   TEXT NOT NULL
);

CREATE INDEX idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id);

CREATE TABLE jwt_denylist (
    jti         TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    expires_at  TEXT NOT NULL
);

CREATE INDEX idx_jwt_denylist_expires ON jwt_denylist(expires_at);

CREATE TABLE flag_eval_stats (
    flag_id            TEXT NOT NULL REFERENCES flags(id) ON DELETE CASCADE,
    environment_id     TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    day                TEXT NOT NULL,
    count              BIGINT NOT NULL DEFAULT 0,
    last_evaluated_at  TEXT NOT NULL,
    PRIMARY KEY (flag_id, environment_id, day)
);
