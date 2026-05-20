-- Flagstone RBAC depth migration (MySQL 8+).
-- Adds project-scoped role bindings, teams, team membership, and team-scoped
-- role bindings on top of the global RBAC tables introduced in 0002_rbac.sql.

CREATE TABLE project_role_bindings (
    user_id     VARCHAR(64) NOT NULL,
    project_id  VARCHAR(64) NOT NULL,
    role_id     VARCHAR(64) NOT NULL,
    PRIMARY KEY (user_id, project_id, role_id),
    INDEX idx_proj_role_user (user_id),
    INDEX idx_proj_role_proj (project_id)
);

CREATE TABLE teams (
    id          VARCHAR(64) NOT NULL PRIMARY KEY,
    name        VARCHAR(255) NOT NULL,
    description TEXT,
    created_at  VARCHAR(40) NOT NULL,
    UNIQUE KEY uq_teams_name (name)
);

CREATE TABLE team_users (
    team_id     VARCHAR(64) NOT NULL,
    user_id     VARCHAR(64) NOT NULL,
    PRIMARY KEY (team_id, user_id),
    INDEX idx_team_users_user (user_id)
);

CREATE TABLE team_role_bindings (
    team_id     VARCHAR(64) NOT NULL,
    project_id  VARCHAR(64) NOT NULL,
    role_id     VARCHAR(64) NOT NULL,
    PRIMARY KEY (team_id, project_id, role_id),
    INDEX idx_team_role_team (team_id)
);
