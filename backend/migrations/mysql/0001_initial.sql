-- Flagstone initial schema (MySQL 8+).
-- All ids are VARCHAR(36) (UUID v4 string). Booleans are TINYINT(1).
-- JSON-shaped columns are stored as TEXT for portability with sqlx::Any (the
-- application layer (de)serialises). Timestamps are VARCHAR(40) holding
-- RFC3339 strings for the same reason — sqlx::Any does not decode native
-- DATETIME/TIMESTAMP types to chrono::DateTime through the Any driver.

CREATE TABLE users (
    id                     VARCHAR(36) NOT NULL PRIMARY KEY,
    email                  VARCHAR(320) NOT NULL,
    password_hash          TEXT NOT NULL,
    password_version       INT NOT NULL DEFAULT 0,
    must_change_password   TINYINT(1) NOT NULL DEFAULT 0,
    name                   VARCHAR(255),
    theme                  VARCHAR(16) NOT NULL DEFAULT 'system',
    role                   VARCHAR(16) NOT NULL DEFAULT 'member',
    created_at             VARCHAR(40) NOT NULL,
    last_login_at          VARCHAR(40) NULL,
    UNIQUE KEY uq_users_email (email)
);

CREATE TABLE projects (
    id           VARCHAR(36) NOT NULL PRIMARY KEY,
    `key`        VARCHAR(64) NOT NULL,
    name         VARCHAR(255) NOT NULL,
    description  TEXT,
    created_at   VARCHAR(40) NOT NULL,
    UNIQUE KEY uq_projects_key (`key`)
);

CREATE TABLE environments (
    id                VARCHAR(36) NOT NULL PRIMARY KEY,
    project_id        VARCHAR(36) NOT NULL,
    `key`             VARCHAR(64) NOT NULL,
    name              VARCHAR(255) NOT NULL,
    color             VARCHAR(32) NOT NULL DEFAULT '#94a3b8',
    require_approval  TINYINT(1) NOT NULL DEFAULT 0,
    sort_order        INT NOT NULL DEFAULT 0,
    created_at        VARCHAR(40) NOT NULL,
    UNIQUE KEY uq_environments_project_key (project_id, `key`),
    CONSTRAINT fk_env_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE flags (
    id               VARCHAR(36) NOT NULL PRIMARY KEY,
    project_id       VARCHAR(36) NOT NULL,
    `key`            VARCHAR(64) NOT NULL,
    name             VARCHAR(255) NOT NULL,
    description      TEXT,
    kind             VARCHAR(16) NOT NULL,
    variants         TEXT NOT NULL,
    default_variant  VARCHAR(64) NOT NULL,
    tags             TEXT NOT NULL,
    prerequisites    TEXT NOT NULL,
    archived         TINYINT(1) NOT NULL DEFAULT 0,
    client_visible   TINYINT(1) NOT NULL DEFAULT 1,
    created_at       VARCHAR(40) NOT NULL,
    updated_at       VARCHAR(40) NOT NULL,
    UNIQUE KEY uq_flags_project_key (project_id, `key`),
    CONSTRAINT fk_flag_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE flag_states (
    flag_id                   VARCHAR(36) NOT NULL,
    environment_id            VARCHAR(36) NOT NULL,
    enabled                   TINYINT(1) NOT NULL DEFAULT 0,
    default_variant_override  VARCHAR(64),
    rules                     TEXT NOT NULL,
    updated_at                VARCHAR(40) NOT NULL,
    PRIMARY KEY (flag_id, environment_id),
    CONSTRAINT fk_fs_flag FOREIGN KEY (flag_id) REFERENCES flags(id) ON DELETE CASCADE,
    CONSTRAINT fk_fs_env FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE CASCADE
);

CREATE TABLE segments (
    id           VARCHAR(36) NOT NULL PRIMARY KEY,
    project_id   VARCHAR(36) NOT NULL,
    `key`        VARCHAR(64) NOT NULL,
    name         VARCHAR(255) NOT NULL,
    description  TEXT,
    conditions   TEXT NOT NULL,
    created_at   VARCHAR(40) NOT NULL,
    updated_at   VARCHAR(40) NOT NULL,
    UNIQUE KEY uq_segments_project_key (project_id, `key`),
    CONSTRAINT fk_seg_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE api_keys (
    id              VARCHAR(36) NOT NULL PRIMARY KEY,
    project_id      VARCHAR(36) NOT NULL,
    environment_id  VARCHAR(36),
    kind            VARCHAR(16) NOT NULL,
    key_prefix      VARCHAR(32) NOT NULL,
    key_last4       VARCHAR(8) NOT NULL,
    key_hash        TEXT NOT NULL,
    name            VARCHAR(255) NOT NULL,
    created_at      VARCHAR(40) NOT NULL,
    last_used_at    VARCHAR(40) NULL,
    INDEX idx_api_keys_prefix (key_prefix),
    INDEX idx_api_keys_project (project_id),
    CONSTRAINT fk_apikey_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    CONSTRAINT fk_apikey_env FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE CASCADE
);

CREATE TABLE audit_log (
    id              VARCHAR(36) NOT NULL PRIMARY KEY,
    actor_user_id   VARCHAR(36),
    action          VARCHAR(64) NOT NULL,
    resource_type   VARCHAR(32) NOT NULL,
    resource_id     VARCHAR(36),
    project_id      VARCHAR(36),
    environment_id  VARCHAR(36),
    payload         TEXT NOT NULL,
    created_at      VARCHAR(40) NOT NULL,
    INDEX idx_audit_created_at (created_at),
    INDEX idx_audit_resource (resource_type, resource_id),
    INDEX idx_audit_actor (actor_user_id),
    CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE pending_changes (
    id                    VARCHAR(36) NOT NULL PRIMARY KEY,
    flag_id               VARCHAR(36) NOT NULL,
    environment_id        VARCHAR(36) NOT NULL,
    requested_by_user_id  VARCHAR(36) NOT NULL,
    action                VARCHAR(32) NOT NULL,
    payload               TEXT NOT NULL,
    before_payload        TEXT NOT NULL,
    status                VARCHAR(16) NOT NULL DEFAULT 'pending',
    reviewer_user_id      VARCHAR(36),
    reviewed_at           VARCHAR(40) NULL,
    reject_reason         TEXT,
    applied_at            VARCHAR(40) NULL,
    created_at            VARCHAR(40) NOT NULL,
    INDEX idx_pending_env_status (environment_id, status),
    CONSTRAINT fk_pc_flag FOREIGN KEY (flag_id) REFERENCES flags(id) ON DELETE CASCADE,
    CONSTRAINT fk_pc_env FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE CASCADE,
    CONSTRAINT fk_pc_requester FOREIGN KEY (requested_by_user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_pc_reviewer FOREIGN KEY (reviewer_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE scheduled_rollouts (
    id                  VARCHAR(36) NOT NULL PRIMARY KEY,
    flag_id             VARCHAR(36) NOT NULL,
    environment_id      VARCHAR(36) NOT NULL,
    scheduled_for       VARCHAR(40) NOT NULL,
    action              VARCHAR(32) NOT NULL,
    payload             TEXT NOT NULL,
    created_by_user_id  VARCHAR(36) NOT NULL,
    status              VARCHAR(16) NOT NULL DEFAULT 'pending',
    fired_at            VARCHAR(40) NULL,
    error               TEXT,
    created_at          VARCHAR(40) NOT NULL,
    INDEX idx_sched_status_for (status, scheduled_for),
    CONSTRAINT fk_sched_flag FOREIGN KEY (flag_id) REFERENCES flags(id) ON DELETE CASCADE,
    CONSTRAINT fk_sched_env FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE CASCADE,
    CONSTRAINT fk_sched_creator FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE webhooks (
    id                  VARCHAR(36) NOT NULL PRIMARY KEY,
    project_id          VARCHAR(36),
    url                 TEXT NOT NULL,
    secret              TEXT,
    events              TEXT NOT NULL,
    enabled             TINYINT(1) NOT NULL DEFAULT 1,
    last_error          TEXT,
    last_delivered_at   VARCHAR(40) NULL,
    created_at          VARCHAR(40) NOT NULL,
    CONSTRAINT fk_wh_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE webhook_deliveries (
    id            VARCHAR(36) NOT NULL PRIMARY KEY,
    webhook_id    VARCHAR(36) NOT NULL,
    event         VARCHAR(64) NOT NULL,
    payload       TEXT NOT NULL,
    status_code   INT,
    response_body TEXT,
    attempt       INT NOT NULL DEFAULT 0,
    succeeded     TINYINT(1) NOT NULL DEFAULT 0,
    created_at    VARCHAR(40) NOT NULL,
    INDEX idx_webhook_deliveries_webhook (webhook_id),
    CONSTRAINT fk_whd_webhook FOREIGN KEY (webhook_id) REFERENCES webhooks(id) ON DELETE CASCADE
);

CREATE TABLE jwt_denylist (
    jti         VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id     VARCHAR(36) NOT NULL,
    expires_at  VARCHAR(40) NOT NULL,
    INDEX idx_jwt_denylist_expires (expires_at)
);

CREATE TABLE flag_eval_stats (
    flag_id            VARCHAR(36) NOT NULL,
    environment_id     VARCHAR(36) NOT NULL,
    day                VARCHAR(10) NOT NULL,
    count              BIGINT NOT NULL DEFAULT 0,
    last_evaluated_at  VARCHAR(40) NOT NULL,
    PRIMARY KEY (flag_id, environment_id, day),
    CONSTRAINT fk_fes_flag FOREIGN KEY (flag_id) REFERENCES flags(id) ON DELETE CASCADE,
    CONSTRAINT fk_fes_env FOREIGN KEY (environment_id) REFERENCES environments(id) ON DELETE CASCADE
);
