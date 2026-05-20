use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    new_id, now_iso,
    user::{read_bool_pub, read_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Environment {
    pub id: String,
    pub project_id: String,
    pub key: String,
    pub name: String,
    pub color: String,
    pub require_approval: bool,
    pub sort_order: i64,
    pub created_at: DateTime<Utc>,
}

impl Environment {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(Environment {
            id: row.try_get("id")?,
            project_id: row.try_get("project_id")?,
            key: row.try_get("key")?,
            name: row.try_get("name")?,
            color: row.try_get("color")?,
            require_approval: read_bool_pub(row, "require_approval")?,
            sort_order: row.try_get::<i64, _>("sort_order")?,
            created_at: read_dt_pub(row, "created_at")?,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateEnvironment {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub require_approval: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateEnvironment {
    pub name: Option<String>,
    pub color: Option<String>,
    pub require_approval: Option<bool>,
}

impl Environment {
    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
    ) -> Result<Vec<Environment>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, project_id, key, name, color, require_approval, sort_order, created_at \
             FROM environments WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC",
        )
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(Environment::from_row).collect()
    }

    pub async fn get_by_key(
        db: &DbPool,
        project_id: &str,
        key: &str,
    ) -> Result<Option<Environment>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, key, name, color, require_approval, sort_order, created_at \
             FROM environments WHERE project_id = ? AND key = ?",
        )
        .bind(project_id)
        .bind(key)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Environment::from_row).transpose()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<Environment>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, key, name, color, require_approval, sort_order, created_at \
             FROM environments WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Environment::from_row).transpose()
    }

    pub async fn count_for_project(db: &DbPool, project_id: &str) -> Result<i64, sqlx::Error> {
        let row = sqlx::query("SELECT COUNT(*) AS c FROM environments WHERE project_id = ?")
            .bind(project_id)
            .fetch_one(&**db)
            .await?;
        row.try_get::<i64, _>("c")
    }

    pub async fn create(
        db: &DbPool,
        project_id: &str,
        c: CreateEnvironment,
        sort_order: i64,
    ) -> Result<Environment, sqlx::Error> {
        let id = new_id();
        sqlx::query(
            "INSERT INTO environments \
             (id, project_id, key, name, color, require_approval, sort_order, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(project_id)
        .bind(&c.key)
        .bind(&c.name)
        .bind(c.color.as_deref().unwrap_or("#94a3b8"))
        .bind(if c.require_approval.unwrap_or(false) { 1_i64 } else { 0_i64 })
        .bind(sort_order)
        .bind(now_iso())
        .execute(&**db)
        .await?;
        Environment::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn update(
        db: &DbPool,
        id: &str,
        u: UpdateEnvironment,
    ) -> Result<Option<Environment>, sqlx::Error> {
        let existing = match Environment::get(db, id).await? {
            Some(e) => e,
            None => return Ok(None),
        };
        let name = u.name.unwrap_or(existing.name);
        let color = u.color.unwrap_or(existing.color);
        let require_approval = u.require_approval.unwrap_or(existing.require_approval);
        sqlx::query(
            "UPDATE environments SET name = ?, color = ?, require_approval = ? WHERE id = ?",
        )
        .bind(&name)
        .bind(&color)
        .bind(if require_approval { 1_i64 } else { 0_i64 })
        .bind(id)
        .execute(&**db)
        .await?;
        Environment::get(db, id).await
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM environments WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }
}
