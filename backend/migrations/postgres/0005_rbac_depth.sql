-- Flagstone RBAC depth migration (PostgreSQL).
-- Adds project-scoped role bindings, teams, team membership, and team-scoped
-- role bindings on top of the global RBAC tables introduced in 0002_rbac.sql.

CREATE TABLE project_role_bindings (
    user_id     TEXT NOT NULL,
    project_id  TEXT NOT NULL,
    role_id     TEXT NOT NULL,
    PRIMARY KEY (user_id, project_id, role_id)
);
CREATE INDEX idx_proj_role_user ON project_role_bindings(user_id);
CREATE INDEX idx_proj_role_proj ON project_role_bindings(project_id);

CREATE TABLE teams (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    description TEXT,
    created_at  TEXT NOT NULL
);

CREATE TABLE team_users (
    team_id     TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    PRIMARY KEY (team_id, user_id)
);
CREATE INDEX idx_team_users_user ON team_users(user_id);

CREATE TABLE team_role_bindings (
    team_id     TEXT NOT NULL,
    project_id  TEXT NOT NULL,
    role_id     TEXT NOT NULL,
    PRIMARY KEY (team_id, project_id, role_id)
);
CREATE INDEX idx_team_role_team ON team_role_bindings(team_id);
