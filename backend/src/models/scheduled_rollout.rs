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
pub struct ScheduledRollout {
    pub id: String,
    pub flag_id: String,
    pub environment_id: String,
    pub scheduled_for: DateTime<Utc>,
    pub action: String,
    pub payload: Value,
    pub created_by_user_id: String,
    pub status: String,
    pub fired_at: Option<DateTime<Utc>>,
    pub error: Option<String>,
    pub created_at: DateTime<Utc>,
}

impl ScheduledRollout {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let payload_s: String = row.try_get("payload")?;
        Ok(ScheduledRollout {
            id: row.try_get("id")?,
            flag_id: row.try_get("flag_id")?,
            environment_id: row.try_get("environment_id")?,
            scheduled_for: read_dt_pub(row, "scheduled_for")?,
            action: row.try_get("action")?,
            payload: serde_json::from_str(&payload_s).unwrap_or(Value::Object(Default::default())),
            created_by_user_id: row.try_get("created_by_user_id")?,
            status: row.try_get("status")?,
            fired_at: read_opt_dt_pub(row, "fired_at")?,
            error: row.try_get("error")?,
            created_at: read_dt_pub(row, "created_at")?,
        })
    }

    pub async fn list(
        db: &DbPool,
        flag_id: Option<&str>,
        environment_id: Option<&str>,
        status: Option<&str>,
        limit: i64,
    ) -> Result<Vec<ScheduledRollout>, sqlx::Error> {
        let mut sql = String::from("SELECT * FROM scheduled_rollouts WHERE 1=1");
        if flag_id.is_some() { sql.push_str(" AND flag_id = ?"); }
        if environment_id.is_some() { sql.push_str(" AND environment_id = ?"); }
        if status.is_some() { sql.push_str(" AND status = ?"); }
        sql.push_str(" ORDER BY scheduled_for ASC LIMIT ?");

        let mut q = sqlx::query(&sql);
        if let Some(v) = flag_id { q = q.bind(v); }
        if let Some(v) = environment_id { q = q.bind(v); }
        if let Some(v) = status { q = q.bind(v); }
        q = q.bind(limit);
        let rows = q.fetch_all(&**db).await?;
        rows.iter().map(ScheduledRollout::from_row).collect()
    }

    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
        limit: i64,
    ) -> Result<Vec<ScheduledRollout>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT sr.* FROM scheduled_rollouts sr \
             JOIN flags f ON f.id = sr.flag_id \
             WHERE f.project_id = ? \
             ORDER BY sr.scheduled_for ASC LIMIT ?",
        )
        .bind(project_id)
        .bind(limit)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(ScheduledRollout::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<ScheduledRollout>, sqlx::Error> {
        let row = sqlx::query("SELECT * FROM scheduled_rollouts WHERE id = ?")
            .bind(id)
            .fetch_optional(&**db)
            .await?;
        row.as_ref().map(ScheduledRollout::from_row).transpose()
    }

    pub async fn create(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
        scheduled_for: &str,
        action: &str,
        payload: &Value,
        created_by_user_id: &str,
    ) -> Result<ScheduledRollout, sqlx::Error> {
        let id = new_id();
        sqlx::query(
            "INSERT INTO scheduled_rollouts \
             (id, flag_id, environment_id, scheduled_for, action, payload, created_by_user_id, \
              status, fired_at, error, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?)",
        )
        .bind(&id)
        .bind(flag_id)
        .bind(environment_id)
        .bind(scheduled_for)
        .bind(action)
        .bind(serde_json::to_string(payload).unwrap_or_else(|_| "{}".into()))
        .bind(created_by_user_id)
        .bind(now_iso())
        .execute(&**db)
        .await?;
        ScheduledRollout::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn cancel(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "UPDATE scheduled_rollouts SET status='cancelled' WHERE id = ? AND status='pending'",
        )
        .bind(id)
        .execute(&**db)
        .await?;
        Ok(res.rows_affected() > 0)
    }
}
