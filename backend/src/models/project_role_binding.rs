//! Project-scoped role bindings.
//!
//! A `project_role_binding` row attaches a (user, role) pair scoped to one
//! project. Unlike the global `user_roles` table, these grants only apply when
//! the request is operating against that project. See docs/RBAC_SPEC.md.

use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::role::Role;
use crate::models::user::{read_bool_pub, read_dt_pub};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectRoleBinding {
    pub user_id: String,
    pub project_id: String,
    pub role_id: String,
}

impl ProjectRoleBinding {
    pub async fn assign(
        db: &DbPool,
        user_id: &str,
        project_id: &str,
        role_id: &str,
    ) -> Result<(), sqlx::Error> {
        let res = sqlx::query(
            "INSERT INTO project_role_bindings (user_id, project_id, role_id) VALUES (?, ?, ?)",
        )
        .bind(user_id)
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

    pub async fn unassign(
        db: &DbPool,
        user_id: &str,
        project_id: &str,
        role_id: &str,
    ) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "DELETE FROM project_role_bindings \
             WHERE user_id = ? AND project_id = ? AND role_id = ?",
        )
        .bind(user_id)
        .bind(project_id)
        .bind(role_id)
        .execute(&**db)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    /// All `Role` rows attached to the given (user, project) tuple.
    pub async fn roles_for_user_project(
        db: &DbPool,
        user_id: &str,
        project_id: &str,
    ) -> Result<Vec<Role>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT r.id, r.key, r.name, r.description, r.is_system, r.permissions, \
             r.created_at, r.updated_at \
             FROM roles r \
             JOIN project_role_bindings prb ON prb.role_id = r.id \
             WHERE prb.user_id = ? AND prb.project_id = ? \
             ORDER BY r.is_system DESC, r.key ASC",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(role_from_row(&row)?);
        }
        Ok(out)
    }

    /// Every (project_id, role_id) binding for one user — useful for listing
    /// what the user has across all projects.
    pub async fn list_for_user(
        db: &DbPool,
        user_id: &str,
    ) -> Result<Vec<ProjectRoleBinding>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT user_id, project_id, role_id FROM project_role_bindings WHERE user_id = ?",
        )
        .bind(user_id)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(ProjectRoleBinding {
                user_id: row.try_get("user_id")?,
                project_id: row.try_get("project_id")?,
                role_id: row.try_get("role_id")?,
            });
        }
        Ok(out)
    }

    /// All user→role bindings for one project.
    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
    ) -> Result<Vec<ProjectRoleBinding>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT user_id, project_id, role_id FROM project_role_bindings WHERE project_id = ?",
        )
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            out.push(ProjectRoleBinding {
                user_id: row.try_get("user_id")?,
                project_id: row.try_get("project_id")?,
                role_id: row.try_get("role_id")?,
            });
        }
        Ok(out)
    }
}

fn role_from_row(row: &sqlx::any::AnyRow) -> Result<Role, sqlx::Error> {
    let perms_raw: String = row.try_get("permissions")?;
    let permissions: Vec<String> = serde_json::from_str(&perms_raw).unwrap_or_default();
    Ok(Role {
        id: row.try_get("id")?,
        key: row.try_get("key")?,
        name: row.try_get("name")?,
        description: row.try_get("description")?,
        is_system: read_bool_pub(row, "is_system")?,
        permissions,
        created_at: read_dt_pub(row, "created_at")?,
        updated_at: read_dt_pub(row, "updated_at")?,
    })
}
