use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{new_id, now_iso, user::read_dt_pub};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Segment {
    pub id: String,
    pub project_id: String,
    pub key: String,
    pub name: String,
    pub description: Option<String>,
    pub conditions: Vec<Value>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl Segment {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let cond_s: String = row.try_get("conditions")?;
        Ok(Segment {
            id: row.try_get("id")?,
            project_id: row.try_get("project_id")?,
            key: row.try_get("key")?,
            name: row.try_get("name")?,
            description: row.try_get("description")?,
            conditions: serde_json::from_str::<Vec<Value>>(&cond_s).unwrap_or_default(),
            created_at: read_dt_pub(row, "created_at")?,
            updated_at: read_dt_pub(row, "updated_at")?,
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateSegment {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub conditions: Vec<Value>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateSegment {
    pub name: Option<String>,
    pub description: Option<String>,
    pub conditions: Option<Vec<Value>>,
}

impl Segment {
    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
    ) -> Result<Vec<Segment>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, project_id, key, name, description, conditions, created_at, updated_at \
             FROM segments WHERE project_id = ? ORDER BY created_at ASC",
        )
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(Segment::from_row).collect()
    }

    pub async fn get_by_key(
        db: &DbPool,
        project_id: &str,
        key: &str,
    ) -> Result<Option<Segment>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, key, name, description, conditions, created_at, updated_at \
             FROM segments WHERE project_id = ? AND key = ?",
        )
        .bind(project_id)
        .bind(key)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Segment::from_row).transpose()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<Segment>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, key, name, description, conditions, created_at, updated_at \
             FROM segments WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Segment::from_row).transpose()
    }

    pub async fn create(
        db: &DbPool,
        project_id: &str,
        c: CreateSegment,
    ) -> Result<Segment, sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        sqlx::query(
            "INSERT INTO segments \
             (id, project_id, key, name, description, conditions, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(project_id)
        .bind(&c.key)
        .bind(&c.name)
        .bind(&c.description)
        .bind(serde_json::to_string(&c.conditions).unwrap_or_else(|_| "[]".into()))
        .bind(&now)
        .bind(&now)
        .execute(&**db)
        .await?;
        Segment::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn update(
        db: &DbPool,
        id: &str,
        u: UpdateSegment,
    ) -> Result<Option<Segment>, sqlx::Error> {
        let existing = match Segment::get(db, id).await? {
            Some(s) => s,
            None => return Ok(None),
        };
        let name = u.name.unwrap_or(existing.name);
        let description = u.description.or(existing.description);
        let conditions = u.conditions.unwrap_or(existing.conditions);
        sqlx::query(
            "UPDATE segments SET name = ?, description = ?, conditions = ?, updated_at = ? \
             WHERE id = ?",
        )
        .bind(&name)
        .bind(&description)
        .bind(serde_json::to_string(&conditions).unwrap_or_else(|_| "[]".into()))
        .bind(now_iso())
        .bind(id)
        .execute(&**db)
        .await?;
        Segment::get(db, id).await
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM segments WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }
}
