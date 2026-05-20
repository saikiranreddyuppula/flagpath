-- Flagstone RBAC migration (SQLite).
-- Adds custom roles, per-user role membership, soft-deactivate flag on users,
-- and per-API-key scopes. See docs/RBAC_SPEC.md.

CREATE TABLE roles (
    id           TEXT PRIMARY KEY,
    key          TEXT UNIQUE NOT NULL,
    name         TEXT NOT NULL,
    description  TEXT,
    is_system    INTEGER NOT NULL DEFAULT 0,
    permissions  TEXT NOT NULL DEFAULT '[]',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);

CREATE TABLE user_roles (
    user_id  TEXT NOT NULL,
    role_id  TEXT NOT NULL,
    PRIMARY KEY (user_id, role_id)
);

CREATE INDEX idx_user_roles_user ON user_roles(user_id);
CREATE INDEX idx_user_roles_role ON user_roles(role_id);

ALTER TABLE users    ADD COLUMN is_active      INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users    ADD COLUMN deactivated_at TEXT;
ALTER TABLE api_keys ADD COLUMN scopes         TEXT NOT NULL DEFAULT '[]';
