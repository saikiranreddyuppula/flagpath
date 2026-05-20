-- Flagstone RBAC migration (MySQL 8+).
-- Adds custom roles, per-user role membership, soft-deactivate flag on users,
-- and per-API-key scopes. See docs/RBAC_SPEC.md.

CREATE TABLE roles (
    id           VARCHAR(36) NOT NULL PRIMARY KEY,
    `key`        VARCHAR(64) NOT NULL,
    name         VARCHAR(255) NOT NULL,
    description  TEXT,
    is_system    TINYINT(1) NOT NULL DEFAULT 0,
    permissions  TEXT NOT NULL,
    created_at   VARCHAR(40) NOT NULL,
    updated_at   VARCHAR(40) NOT NULL,
    UNIQUE KEY uq_roles_key (`key`)
);

CREATE TABLE user_roles (
    user_id  VARCHAR(36) NOT NULL,
    role_id  VARCHAR(36) NOT NULL,
    PRIMARY KEY (user_id, role_id),
    INDEX idx_user_roles_user (user_id),
    INDEX idx_user_roles_role (role_id)
);

ALTER TABLE users    ADD COLUMN is_active      TINYINT(1) NOT NULL DEFAULT 1;
ALTER TABLE users    ADD COLUMN deactivated_at VARCHAR(40) NULL;
ALTER TABLE api_keys ADD COLUMN scopes         TEXT NOT NULL;
