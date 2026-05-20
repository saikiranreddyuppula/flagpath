use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    new_id, now_iso,
    user::{read_bool_pub, read_dt_pub, read_opt_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Webhook {
    pub id: String,
    pub project_id: Option<String>,
    pub url: String,
    #[serde(skip_serializing)]
    pub secret: Option<String>,
    pub events: Vec<String>,
    pub enabled: bool,
    pub last_error: Option<String>,
    pub last_delivered_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

impl Webhook {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let events_s: String = row.try_get("events")?;
        Ok(Webhook {
            id: row.try_get("id")?,
            project_id: row.try_get("project_id")?,
            url: row.try_get("url")?,
            secret: row.try_get("secret")?,
            events: serde_json::from_str(&events_s).unwrap_or_default(),
            enabled: read_bool_pub(row, "enabled")?,
            last_error: row.try_get("last_error")?,
            last_delivered_at: read_opt_dt_pub(row, "last_delivered_at")?,
            created_at: read_dt_pub(row, "created_at")?,
        })
    }

    pub async fn list(db: &DbPool, limit: i64) -> Result<Vec<Webhook>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, project_id, url, secret, events, enabled, last_error, last_delivered_at, \
             created_at FROM webhooks ORDER BY created_at DESC LIMIT ?",
        )
        .bind(limit)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(Webhook::from_row).collect()
    }

    pub async fn list_for_project(
        db: &DbPool,
        project_id: Option<&str>,
    ) -> Result<Vec<Webhook>, sqlx::Error> {
        let rows = match project_id {
            Some(pid) => sqlx::query(
                "SELECT id, project_id, url, secret, events, enabled, last_error, last_delivered_at, \
                 created_at FROM webhooks WHERE project_id = ? OR project_id IS NULL \
                 ORDER BY created_at DESC",
            )
            .bind(pid)
            .fetch_all(&**db)
            .await?,
            None => sqlx::query(
                "SELECT id, project_id, url, secret, events, enabled, last_error, last_delivered_at, \
                 created_at FROM webhooks WHERE project_id IS NULL \
                 ORDER BY created_at DESC",
            )
            .fetch_all(&**db)
            .await?,
        };
        rows.iter().map(Webhook::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<Webhook>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, url, secret, events, enabled, last_error, last_delivered_at, \
             created_at FROM webhooks WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Webhook::from_row).transpose()
    }

    pub async fn create(
        db: &DbPool,
        url: &str,
        events: &[String],
        secret: Option<&str>,
        project_id: Option<&str>,
    ) -> Result<Webhook, sqlx::Error> {
        let id = new_id();
        sqlx::query(
            "INSERT INTO webhooks \
             (id, project_id, url, secret, events, enabled, last_error, last_delivered_at, created_at) \
             VALUES (?, ?, ?, ?, ?, 1, NULL, NULL, ?)",
        )
        .bind(&id)
        .bind(project_id)
        .bind(url)
        .bind(secret)
        .bind(serde_json::to_string(events).unwrap_or_else(|_| "[]".into()))
        .bind(now_iso())
        .execute(&**db)
        .await?;
        Webhook::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM webhooks WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }
}
