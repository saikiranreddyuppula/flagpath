use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    new_id, now_iso,
    user::{read_dt_pub, read_opt_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub key: String,
    pub name: String,
    pub description: Option<String>,
    pub created_at: DateTime<Utc>,
}

impl Project {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(Project {
            id: row.try_get("id")?,
            key: row.try_get("key")?,
            name: row.try_get("name")?,
            description: row.try_get("description")?,
            created_at: read_dt_pub(row, "created_at")?,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateProject {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateProject {
    pub name: Option<String>,
    pub description: Option<String>,
}

impl Project {
    pub async fn list(db: &DbPool, limit: i64) -> Result<Vec<Project>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, key, name, description, created_at \
             FROM projects ORDER BY created_at ASC LIMIT ?",
        )
        .bind(limit)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(Project::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<Project>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, key, name, description, created_at FROM projects WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Project::from_row).transpose()
    }

    pub async fn get_by_key(db: &DbPool, key: &str) -> Result<Option<Project>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, key, name, description, created_at FROM projects WHERE key = ?",
        )
        .bind(key)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Project::from_row).transpose()
    }

    /// Resolve a path param that may be either a project `id` (UUID) or a
    /// human-readable `key` (e.g. "default"). Tries id first, falls back to
    /// key. The dashboard routes pages by key (`/projects/:projectKey/...`),
    /// while internal links and audit logs use ids.
    pub async fn resolve(db: &DbPool, id_or_key: &str) -> Result<Option<Project>, sqlx::Error> {
        if let Some(p) = Self::get(db, id_or_key).await? {
            return Ok(Some(p));
        }
        Self::get_by_key(db, id_or_key).await
    }

    pub async fn create(db: &DbPool, c: CreateProject) -> Result<Project, sqlx::Error> {
        let id = new_id();
        sqlx::query(
            "INSERT INTO projects (id, key, name, description, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&c.key)
        .bind(&c.name)
        .bind(&c.description)
        .bind(now_iso())
        .execute(&**db)
        .await?;
        Project::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn update(
        db: &DbPool,
        id: &str,
        u: UpdateProject,
    ) -> Result<Option<Project>, sqlx::Error> {
        let existing = match Project::get(db, id).await? {
            Some(p) => p,
            None => return Ok(None),
        };
        let name = u.name.unwrap_or(existing.name);
        let description = u.description.or(existing.description);
        sqlx::query("UPDATE projects SET name = ?, description = ? WHERE id = ?")
            .bind(&name)
            .bind(&description)
            .bind(id)
            .execute(&**db)
            .await?;
        Project::get(db, id).await
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM projects WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }
}

#[allow(dead_code)]
fn _silence_imports() {
    let _ = read_opt_dt_pub;
}
