use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    new_id, now_iso,
    user::{read_dt_pub, read_opt_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApiKey {
    pub id: String,
    pub project_id: String,
    pub environment_id: Option<String>,
    pub kind: String,
    pub key_prefix: String,
    pub key_last4: String,
    #[serde(skip_serializing)]
    pub key_hash: String,
    pub name: String,
    pub scopes: Vec<String>,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
}

impl ApiKey {
    fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let scopes_raw: Option<String> = row.try_get("scopes").ok();
        let scopes: Vec<String> = match scopes_raw {
            Some(s) if !s.is_empty() => serde_json::from_str(&s).unwrap_or_default(),
            _ => Vec::new(),
        };
        Ok(ApiKey {
            id: row.try_get("id")?,
            project_id: row.try_get("project_id")?,
            environment_id: row.try_get("environment_id")?,
            kind: row.try_get("kind")?,
            key_prefix: row.try_get("key_prefix")?,
            key_last4: row.try_get("key_last4")?,
            key_hash: row.try_get("key_hash")?,
            name: row.try_get("name")?,
            scopes,
            created_at: read_dt_pub(row, "created_at")?,
            last_used_at: read_opt_dt_pub(row, "last_used_at")?,
        })
    }

    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
    ) -> Result<Vec<ApiKey>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, project_id, environment_id, kind, key_prefix, key_last4, key_hash, name, scopes, \
             created_at, last_used_at FROM api_keys WHERE project_id = ? ORDER BY created_at DESC",
        )
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(ApiKey::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<ApiKey>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, environment_id, kind, key_prefix, key_last4, key_hash, name, scopes, \
             created_at, last_used_at FROM api_keys WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(ApiKey::from_row).transpose()
    }

    pub async fn list_by_prefix(
        db: &DbPool,
        prefix: &str,
    ) -> Result<Vec<ApiKey>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, project_id, environment_id, kind, key_prefix, key_last4, key_hash, name, scopes, \
             created_at, last_used_at FROM api_keys WHERE key_prefix = ?",
        )
        .bind(prefix)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(ApiKey::from_row).collect()
    }

    pub async fn create(
        db: &DbPool,
        project_id: &str,
        environment_id: Option<&str>,
        kind: &str,
        name: &str,
        key_prefix: &str,
        key_last4: &str,
        key_hash: &str,
    ) -> Result<ApiKey, sqlx::Error> {
        let id = new_id();
        sqlx::query(
            "INSERT INTO api_keys \
             (id, project_id, environment_id, kind, key_prefix, key_last4, key_hash, name, \
              created_at, last_used_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
        )
        .bind(&id)
        .bind(project_id)
        .bind(environment_id)
        .bind(kind)
        .bind(key_prefix)
        .bind(key_last4)
        .bind(key_hash)
        .bind(name)
        .bind(now_iso())
        .execute(&**db)
        .await?;
        ApiKey::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM api_keys WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn rotate(
        db: &DbPool,
        id: &str,
        key_prefix: &str,
        key_last4: &str,
        key_hash: &str,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE api_keys SET key_prefix = ?, key_last4 = ?, key_hash = ? WHERE id = ?",
        )
        .bind(key_prefix)
        .bind(key_last4)
        .bind(key_hash)
        .bind(id)
        .execute(&**db)
        .await?;
        Ok(())
    }

    pub async fn update_meta(
        db: &DbPool,
        id: &str,
        name: Option<&str>,
        scopes: Option<&[String]>,
    ) -> Result<(), sqlx::Error> {
        let existing = match ApiKey::get(db, id).await? {
            Some(k) => k,
            None => return Err(sqlx::Error::RowNotFound),
        };
        let new_name = name.unwrap_or(&existing.name).to_string();
        let new_scopes_vec = match scopes {
            Some(s) => s.to_vec(),
            None => existing.scopes.clone(),
        };
        let new_scopes_json =
            serde_json::to_string(&new_scopes_vec).unwrap_or_else(|_| "[]".into());
        sqlx::query("UPDATE api_keys SET name = ?, scopes = ? WHERE id = ?")
            .bind(&new_name)
            .bind(&new_scopes_json)
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(())
    }

    pub async fn touch_last_used(db: &DbPool, id: &str) {
        let _ = sqlx::query("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
            .bind(now_iso())
            .bind(id)
            .execute(&**db)
            .await;
    }
}
