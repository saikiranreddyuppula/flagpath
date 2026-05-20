-- Flagstone experimentation tables (MySQL 8+).
-- Mirrors the SQLite shape but uses VARCHAR widths consistent with 0001.

CREATE TABLE experiment_groups (
    id                  VARCHAR(36) NOT NULL PRIMARY KEY,
    project_id          VARCHAR(36) NOT NULL,
    `key`               VARCHAR(64) NOT NULL,
    name                VARCHAR(255) NOT NULL,
    description         TEXT,
    traffic_percent     INT NOT NULL DEFAULT 100,
    created_at          VARCHAR(40) NOT NULL,
    UNIQUE KEY uq_exp_group_proj_key (project_id, `key`),
    CONSTRAINT fk_exp_group_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE experiment_group_flags (
    group_id            VARCHAR(36) NOT NULL,
    flag_id             VARCHAR(36) NOT NULL,
    slice_start         INT NOT NULL,
    slice_end           INT NOT NULL,
    variant             VARCHAR(64),
    PRIMARY KEY (group_id, flag_id),
    INDEX idx_exp_group_flag (flag_id),
    CONSTRAINT fk_egf_group FOREIGN KEY (group_id) REFERENCES experiment_groups(id) ON DELETE CASCADE,
    CONSTRAINT fk_egf_flag FOREIGN KEY (flag_id) REFERENCES flags(id) ON DELETE CASCADE
);

CREATE TABLE conversion_events (
    id                  VARCHAR(36) NOT NULL PRIMARY KEY,
    project_id          VARCHAR(36) NOT NULL,
    environment_id      VARCHAR(36) NOT NULL,
    flag_id             VARCHAR(36) NOT NULL,
    event_name          VARCHAR(128) NOT NULL,
    context_hash        VARCHAR(64) NOT NULL,
    variant_seen        VARCHAR(64),
    received_at         VARCHAR(40) NOT NULL,
    INDEX idx_conv_event_flag (flag_id, received_at),
    INDEX idx_conv_event_name (flag_id, event_name, received_at)
);
