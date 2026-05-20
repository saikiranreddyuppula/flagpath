use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    new_id, now_iso,
    user::{read_dt_pub, read_opt_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PendingChange {
    pub id: String,
    pub flag_id: String,
    pub environment_id: String,
    pub requested_by_user_id: String,
    pub action: String,
    pub payload: String,
    pub before_payload: String,
    pub status: String,
    pub reviewer_user_id: Option<String>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub reject_reason: Option<String>,
    pub applied_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

impl PendingChange {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(PendingChange {
            id: row.try_get("id")?,
            flag_id: row.try_get("flag_id")?,
            environment_id: row.try_get("environment_id")?,
            requested_by_user_id: row.try_get("requested_by_user_id")?,
            action: row.try_get("action")?,
            payload: row.try_get("payload")?,
            before_payload: row.try_get("before_payload")?,
            status: row.try_get("status")?,
            reviewer_user_id: row.try_get("reviewer_user_id")?,
            reviewed_at: read_opt_dt_pub(row, "reviewed_at")?,
            reject_reason: row.try_get("reject_reason")?,
            applied_at: read_opt_dt_pub(row, "applied_at")?,
            created_at: read_dt_pub(row, "created_at")?,
        })
    }

    /// `(status, project_id, environment_id, limit)`.
    pub async fn list(
        db: &DbPool,
        status: Option<&str>,
        _project_id: Option<&str>,
        environment_id: Option<&str>,
        limit: i64,
    ) -> Result<Vec<PendingChange>, sqlx::Error> {
        // project_id is currently informational; pending_changes lives at the env level.
        let rows = match (environment_id, status) {
            (Some(env), Some(st)) => sqlx::query(
                "SELECT * FROM pending_changes WHERE environment_id = ? AND status = ? \
                 ORDER BY created_at DESC LIMIT ?",
            )
            .bind(env)
            .bind(st)
            .bind(limit)
            .fetch_all(&**db)
            .await?,
            (Some(env), None) => sqlx::query(
                "SELECT * FROM pending_changes WHERE environment_id = ? \
                 ORDER BY created_at DESC LIMIT ?",
            )
            .bind(env)
            .bind(limit)
            .fetch_all(&**db)
            .await?,
            (None, Some(st)) => sqlx::query(
                "SELECT * FROM pending_changes WHERE status = ? \
                 ORDER BY created_at DESC LIMIT ?",
            )
            .bind(st)
            .bind(limit)
            .fetch_all(&**db)
            .await?,
            (None, None) => sqlx::query(
                "SELECT * FROM pending_changes ORDER BY created_at DESC LIMIT ?",
            )
            .bind(limit)
            .fetch_all(&**db)
            .await?,
        };
        rows.iter().map(PendingChange::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<PendingChange>, sqlx::Error> {
        let row = sqlx::query("SELECT * FROM pending_changes WHERE id = ?")
            .bind(id)
            .fetch_optional(&**db)
            .await?;
        row.as_ref().map(PendingChange::from_row).transpose()
    }

    pub async fn create(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
        requested_by_user_id: &str,
        action: &str,
        payload: &Value,
        before_payload: &Value,
    ) -> Result<PendingChange, sqlx::Error> {
        let id = new_id();
        sqlx::query(
            "INSERT INTO pending_changes \
             (id, flag_id, environment_id, requested_by_user_id, action, payload, before_payload, \
              status, reviewer_user_id, reviewed_at, reject_reason, applied_at, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, NULL, ?)",
        )
        .bind(&id)
        .bind(flag_id)
        .bind(environment_id)
        .bind(requested_by_user_id)
        .bind(action)
        .bind(serde_json::to_string(payload).unwrap_or_else(|_| "{}".into()))
        .bind(serde_json::to_string(before_payload).unwrap_or_else(|_| "{}".into()))
        .bind(now_iso())
        .execute(&**db)
        .await?;
        PendingChange::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }
}
