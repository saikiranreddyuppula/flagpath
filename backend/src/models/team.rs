//! Teams + team membership + team-scoped role bindings.
//!
//! A team groups users so an admin can grant roles to many people at once.
//! Team role bindings are always project-scoped (same shape as
//! `project_role_bindings` but keyed by `team_id`). See docs/RBAC_SPEC.md.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::role::Role;
use crate::models::user::{read_bool_pub, read_dt_pub};
use crate::models::{new_id, now_iso};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Team {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamUser {
    pub team_id: String,
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamRoleBinding {
    pub team_id: String,
    pub project_id: String,
    pub role_id: String,
}

impl Team {
    fn from_row(row: &sqlx::any::AnyRow) -> Result<Team, sqlx::Error> {
        Ok(Team {
            id: row.try_get("id")?,
            name: row.try_get("name")?,
            description: row.try_get("description")?,
            created_at: read_dt_pub(row, "created_at")?,
        })
    }

    pub async fn list(db: &DbPool) -> Result<Vec<Team>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, name, description, created_at FROM teams ORDER BY name ASC",
        )
        .fetch_all(&**db)
        .await?;
        rows.iter().map(Team::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<Team>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, name, description, created_at FROM teams WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Team::from_row).transpose()
    }

    pub async fn get_by_name(db: &DbPool, name: &str) -> Result<Option<Team>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, name, description, created_at FROM teams WHERE name = ?",
        )
        .bind(name)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Team::from_row).transpose()
    }

    pub async fn create_team(
        db: &DbPool,
        name: &str,
        description: Option<&str>,
    ) -> Result<Team, sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        sqlx::query(
            "INSERT INTO teams (id, name, description, created_at) VALUES (?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(name)
        .bind(description)
        .bind(&now)
        .execute(&**db)
        .await?;
        Team::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn update(
        db: &DbPool,
        id: &str,
        name: Option<&str>,
        description: Option<Option<&str>>,
    ) -> Result<Option<Team>, sqlx::Error> {
        let existing = match Team::get(db, id).await? {
            Some(t) => t,
            None => return Ok(None),
        };
        let new_name = name.unwrap_or(&existing.name).to_string();
        let new_desc = match description {
            Some(d) => d.map(|s| s.to_string()),
            None => existing.description.clone(),
        };
        sqlx::query("UPDATE teams SET name = ?, description = ? WHERE id = ?")
            .bind(&new_name)
            .bind(&new_desc)
            .bind(id)
            .execute(&**db)
            .await?;
        Team::get(db, id).await
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        // Cascade memberships + role bindings manually (sqlx::Any avoids FK
        // syntax differences across drivers).
        sqlx::query("DELETE FROM team_users WHERE team_id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        sqlx::query("DELETE FROM team_role_bindings WHERE team_id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        let res = sqlx::query("DELETE FROM teams WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }
}

impl TeamUser {
    pub async fn add_user_to_team(
        db: &DbPool,
        team_id: &str,
        user_id: &str,
    ) -> Result<(), sqlx::Error> {
        let res = sqlx::query(
            "INSERT INTO team_users (team_id, user_id) VALUES (?, ?)",
        )
        .bind(team_id)
        .bind(user_id)
        .execute(&**db)
        .await;
        match res {
            Ok(_) => Ok(()),
            Err(e) => {
                let s = e.to_string().to_ascii_lowercase();
                if s.contains("unique") || s.contains("duplicate") {
                    return Ok(());
                }
                Err(e)
            }
        }
    }

    pub async fn remove_user_from_team(
        db: &DbPool,
        team_id: &str,
        user_id: &str,
    ) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "DELETE FROM team_users WHERE team_id = ? AND user_id = ?",
        )
        .bind(team_id)
        .bind(user_id)
        .execute(&**db)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn members(db: &DbPool, team_id: &str) -> Result<Vec<String>, sqlx::Error> {
        let rows = sqlx::query("SELECT user_id FROM team_users WHERE team_id = ?")
            .bind(team_id)
            .fetch_all(&**db)
            .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(row.try_get::<String, _>("user_id")?);
        }
        Ok(out)
    }

    /// Every team a user belongs to.
    pub async fn teams_for_user(db: &DbPool, user_id: &str) -> Result<Vec<Team>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT t.id, t.name, t.description, t.created_at \
             FROM teams t JOIN team_users tu ON tu.team_id = t.id \
             WHERE tu.user_id = ? ORDER BY t.name ASC",
        )
        .bind(user_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(Team::from_row).collect()
    }
}

impl TeamRoleBinding {
    pub async fn assign_team_role(
        db: &DbPool,
        team_id: &str,
        project_id: &str,
        role_id: &str,
    ) -> Result<(), sqlx::Error> {
        let res = sqlx::query(
            "INSERT INTO team_role_bindings (team_id, project_id, role_id) VALUES (?, ?, ?)",
        )
        .bind(team_id)
        .bind(project_id)
        .bind(role_id)
        .execute(&**db)
        .await;
        match res {
            Ok(_) => Ok(()),
            Err(e) => {
                let s = e.to_string().to_ascii_lowercase();
                if s.contains("unique") || s.contains("duplicate") {
                    return Ok(());
                }
                Err(e)
            }
        }
    }

    pub async fn unassign_team_role(
        db: &DbPool,
        team_id: &str,
        project_id: &str,
        role_id: &str,
    ) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "DELETE FROM team_role_bindings \
             WHERE team_id = ? AND project_id = ? AND role_id = ?",
        )
        .bind(team_id)
        .bind(project_id)
        .bind(role_id)
        .execute(&**db)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn list_for_team(
        db: &DbPool,
        team_id: &str,
    ) -> Result<Vec<TeamRoleBinding>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT team_id, project_id, role_id FROM team_role_bindings WHERE team_id = ?",
        )
        .bind(team_id)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(TeamRoleBinding {
                team_id: row.try_get("team_id")?,
                project_id: row.try_get("project_id")?,
                role_id: row.try_get("role_id")?,
            });
        }
        Ok(out)
    }

    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
    ) -> Result<Vec<TeamRoleBinding>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT team_id, project_id, role_id FROM team_role_bindings WHERE project_id = ?",
        )
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(TeamRoleBinding {
                team_id: row.try_get("team_id")?,
                project_id: row.try_get("project_id")?,
                role_id: row.try_get("role_id")?,
            });
        }
        Ok(out)
    }

    /// Every `Role` the user inherits from their teams for a given project.
    pub async fn roles_for_user_project(
        db: &DbPool,
        user_id: &str,
        project_id: &str,
    ) -> Result<Vec<Role>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT r.id, r.key, r.name, r.description, r.is_system, r.permissions, \
             r.created_at, r.updated_at \
             FROM roles r \
             JOIN team_role_bindings trb ON trb.role_id = r.id \
             JOIN team_users tu ON tu.team_id = trb.team_id \
             WHERE tu.user_id = ? AND trb.project_id = ? \
             ORDER BY r.is_system DESC, r.key ASC",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            let perms_raw: String = row.try_get("permissions")?;
            let permissions: Vec<String> =
                serde_json::from_str(&perms_raw).unwrap_or_default();
            out.push(Role {
                id: row.try_get("id")?,
                key: row.try_get("key")?,
                name: row.try_get("name")?,
                description: row.try_get("description")?,
                is_system: read_bool_pub(&row, "is_system")?,
                permissions,
                created_at: read_dt_pub(&row, "created_at")?,
                updated_at: read_dt_pub(&row, "updated_at")?,
            });
        }
        Ok(out)
    }
}
