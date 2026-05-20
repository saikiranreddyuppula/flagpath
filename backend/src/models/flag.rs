use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    new_id, now_iso,
    user::{read_bool_pub, read_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Flag {
    pub id: String,
    pub project_id: String,
    pub key: String,
    pub name: String,
    pub description: Option<String>,
    pub kind: String,
    pub variants: Map<String, Value>,
    pub default_variant: String,
    pub tags: Vec<String>,
    pub prerequisites: Vec<Value>,
    pub archived: bool,
    pub client_visible: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(default)]
    pub stale_since: Option<String>,
    #[serde(default)]
    pub last_evaluated_at: Option<String>,
}

impl Flag {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let variants_s: String = row.try_get("variants")?;
        let tags_s: String = row.try_get("tags")?;
        let prereq_s: String = row.try_get("prerequisites")?;
        let variants = serde_json::from_str::<Value>(&variants_s)
            .ok()
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default();
        let tags = serde_json::from_str::<Vec<String>>(&tags_s).unwrap_or_default();
        let prerequisites = serde_json::from_str::<Vec<Value>>(&prereq_s).unwrap_or_default();
        Ok(Flag {
            id: row.try_get("id")?,
            project_id: row.try_get("project_id")?,
            key: row.try_get("key")?,
            name: row.try_get("name")?,
            description: row.try_get("description")?,
            kind: row.try_get("kind")?,
            variants,
            default_variant: row.try_get("default_variant")?,
            tags,
            prerequisites,
            archived: read_bool_pub(row, "archived")?,
            client_visible: read_bool_pub(row, "client_visible")?,
            created_at: read_dt_pub(row, "created_at")?,
            updated_at: read_dt_pub(row, "updated_at")?,
            stale_since: row.try_get("stale_since").ok().flatten(),
            last_evaluated_at: row.try_get("last_evaluated_at").ok().flatten(),
        })
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateFlag {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub kind: String,
    pub variants: Value,
    pub default_variant: String,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub prerequisites: Option<Vec<Value>>,
    #[serde(default)]
    pub client_visible: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateFlag {
    pub name: Option<String>,
    pub description: Option<String>,
    pub archived: Option<bool>,
    pub default_variant: Option<String>,
    pub variants: Option<Value>,
    pub client_visible: Option<bool>,
    pub prerequisites: Option<Vec<Value>>,
    pub tags: Option<Vec<String>>,
}

impl Flag {
    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
    ) -> Result<Vec<Flag>, sqlx::Error> {
        Flag::list_for_project_filtered(db, project_id, None, 1000).await
    }

    pub async fn list_for_project_filtered(
        db: &DbPool,
        project_id: &str,
        archived: Option<bool>,
        limit: i64,
    ) -> Result<Vec<Flag>, sqlx::Error> {
        let rows = match archived {
            None => sqlx::query(
                "SELECT id, project_id, key, name, description, kind, variants, default_variant, \
                 tags, prerequisites, archived, client_visible, created_at, updated_at, \
                 stale_since, last_evaluated_at \
                 FROM flags WHERE project_id = ? ORDER BY created_at DESC LIMIT ?",
            )
            .bind(project_id)
            .bind(limit)
            .fetch_all(&**db)
            .await?,
            Some(arch) => sqlx::query(
                "SELECT id, project_id, key, name, description, kind, variants, default_variant, \
                 tags, prerequisites, archived, client_visible, created_at, updated_at, \
                 stale_since, last_evaluated_at \
                 FROM flags WHERE project_id = ? AND archived = ? ORDER BY created_at DESC LIMIT ?",
            )
            .bind(project_id)
            .bind(if arch { 1_i64 } else { 0_i64 })
            .bind(limit)
            .fetch_all(&**db)
            .await?,
        };
        rows.iter().map(Flag::from_row).collect()
    }

    pub async fn get_by_key(
        db: &DbPool,
        project_id: &str,
        key: &str,
    ) -> Result<Option<Flag>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, key, name, description, kind, variants, default_variant, \
             tags, prerequisites, archived, client_visible, created_at, updated_at, \
             stale_since, last_evaluated_at \
             FROM flags WHERE project_id = ? AND key = ?",
        )
        .bind(project_id)
        .bind(key)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Flag::from_row).transpose()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<Flag>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, key, name, description, kind, variants, default_variant, \
             tags, prerequisites, archived, client_visible, created_at, updated_at, \
             stale_since, last_evaluated_at \
             FROM flags WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Flag::from_row).transpose()
    }

    pub async fn create(
        db: &DbPool,
        project_id: &str,
        c: CreateFlag,
    ) -> Result<Flag, sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        sqlx::query(
            "INSERT INTO flags \
             (id, project_id, key, name, description, kind, variants, default_variant, \
              tags, prerequisites, archived, client_visible, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(project_id)
        .bind(&c.key)
        .bind(&c.name)
        .bind(&c.description)
        .bind(&c.kind)
        .bind(serde_json::to_string(&c.variants).unwrap_or_else(|_| "{}".into()))
        .bind(&c.default_variant)
        .bind(serde_json::to_string(&c.tags.unwrap_or_default()).unwrap_or_else(|_| "[]".into()))
        .bind(serde_json::to_string(&c.prerequisites.unwrap_or_default()).unwrap_or_else(|_| "[]".into()))
        .bind(0_i64)
        .bind(if c.client_visible.unwrap_or(true) { 1_i64 } else { 0_i64 })
        .bind(&now)
        .bind(&now)
        .execute(&**db)
        .await?;
        Flag::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM flags WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }
}
