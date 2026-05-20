use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{new_id, now_iso, user::read_dt_pub};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditLog {
    pub id: String,
    pub actor_user_id: Option<String>,
    pub action: String,
    pub resource_type: String,
    pub resource_id: Option<String>,
    pub project_id: Option<String>,
    pub environment_id: Option<String>,
    pub payload: Value,
    pub created_at: DateTime<Utc>,
}

impl AuditLog {
    fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let payload_s: String = row.try_get("payload")?;
        Ok(AuditLog {
            id: row.try_get("id")?,
            actor_user_id: row.try_get("actor_user_id")?,
            action: row.try_get("action")?,
            resource_type: row.try_get("resource_type")?,
            resource_id: row.try_get("resource_id")?,
            project_id: row.try_get("project_id")?,
            environment_id: row.try_get("environment_id")?,
            payload: serde_json::from_str(&payload_s).unwrap_or(Value::Object(Default::default())),
            created_at: read_dt_pub(row, "created_at")?,
        })
    }

    pub async fn list(db: &DbPool, limit: i64) -> Result<Vec<AuditLog>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, actor_user_id, action, resource_type, resource_id, project_id, \
             environment_id, payload, created_at \
             FROM audit_log ORDER BY created_at DESC LIMIT ?",
        )
        .bind(limit)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(AuditLog::from_row).collect()
    }

    pub async fn record(
        db: &DbPool,
        actor_user_id: Option<&str>,
        action: &str,
        resource_type: &str,
        resource_id: Option<&str>,
        project_id: Option<&str>,
        environment_id: Option<&str>,
        payload: &Value,
    ) -> Result<(), sqlx::Error> {
        let id = new_id();
        sqlx::query(
            "INSERT INTO audit_log \
             (id, actor_user_id, action, resource_type, resource_id, project_id, environment_id, \
              payload, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(actor_user_id)
        .bind(action)
        .bind(resource_type)
        .bind(resource_id)
        .bind(project_id)
        .bind(environment_id)
        .bind(serde_json::to_string(payload).unwrap_or_else(|_| "{}".into()))
        .bind(now_iso())
        .execute(&**db)
        .await?;
        Ok(())
    }
}
