//! Experiment groups (mutex slices) and conversion-event records.
//!
//! Auto-graduating rollouts are stored in `scheduled_rollouts` with
//! `action = 'graduate_rollout'`; we don't need a dedicated model for them.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{new_id, now_iso, user::read_dt_pub};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExperimentGroup {
    pub id: String,
    pub project_id: String,
    pub key: String,
    pub name: String,
    pub description: Option<String>,
    pub traffic_percent: i64,
    pub created_at: DateTime<Utc>,
}

impl ExperimentGroup {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(ExperimentGroup {
            id: row.try_get("id")?,
            project_id: row.try_get("project_id")?,
            key: row.try_get("key")?,
            name: row.try_get("name")?,
            description: row.try_get("description")?,
            traffic_percent: row.try_get::<i64, _>("traffic_percent")?,
            created_at: read_dt_pub(row, "created_at")?,
        })
    }

    pub async fn list_for_project(
        db: &DbPool,
        project_id: &str,
    ) -> Result<Vec<ExperimentGroup>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, project_id, key, name, description, traffic_percent, created_at \
             FROM experiment_groups WHERE project_id = ? ORDER BY created_at DESC",
        )
        .bind(project_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(ExperimentGroup::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<ExperimentGroup>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, project_id, key, name, description, traffic_percent, created_at \
             FROM experiment_groups WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(ExperimentGroup::from_row).transpose()
    }

    pub async fn create(
        db: &DbPool,
        project_id: &str,
        key: &str,
        name: &str,
        description: Option<&str>,
        traffic_percent: i64,
    ) -> Result<ExperimentGroup, sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        sqlx::query(
            "INSERT INTO experiment_groups (id, project_id, key, name, description, traffic_percent, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(project_id)
        .bind(key)
        .bind(name)
        .bind(description)
        .bind(traffic_percent)
        .bind(&now)
        .execute(&**db)
        .await?;
        ExperimentGroup::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn update(
        db: &DbPool,
        id: &str,
        name: Option<&str>,
        description: Option<&str>,
        traffic_percent: Option<i64>,
    ) -> Result<(), sqlx::Error> {
        if let Some(n) = name {
            sqlx::query("UPDATE experiment_groups SET name = ? WHERE id = ?")
                .bind(n)
                .bind(id)
                .execute(&**db)
                .await?;
        }
        if let Some(d) = description {
            sqlx::query("UPDATE experiment_groups SET description = ? WHERE id = ?")
                .bind(d)
                .bind(id)
                .execute(&**db)
                .await?;
        }
        if let Some(t) = traffic_percent {
            sqlx::query("UPDATE experiment_groups SET traffic_percent = ? WHERE id = ?")
                .bind(t)
                .bind(id)
                .execute(&**db)
                .await?;
        }
        Ok(())
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM experiment_groups WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExperimentGroupFlag {
    pub group_id: String,
    pub flag_id: String,
    pub slice_start: i64,
    pub slice_end: i64,
    pub variant: Option<String>,
}

impl ExperimentGroupFlag {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(ExperimentGroupFlag {
            group_id: row.try_get("group_id")?,
            flag_id: row.try_get("flag_id")?,
            slice_start: row.try_get::<i64, _>("slice_start")?,
            slice_end: row.try_get::<i64, _>("slice_end")?,
            variant: row.try_get("variant")?,
        })
    }

    pub async fn list_for_group(
        db: &DbPool,
        group_id: &str,
    ) -> Result<Vec<ExperimentGroupFlag>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT group_id, flag_id, slice_start, slice_end, variant \
             FROM experiment_group_flags WHERE group_id = ? ORDER BY slice_start ASC",
        )
        .bind(group_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(ExperimentGroupFlag::from_row).collect()
    }

    pub async fn upsert(
        db: &DbPool,
        group_id: &str,
        flag_id: &str,
        slice_start: i64,
        slice_end: i64,
        variant: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        let res = sqlx::query(
            "UPDATE experiment_group_flags SET slice_start = ?, slice_end = ?, variant = ? \
             WHERE group_id = ? AND flag_id = ?",
        )
        .bind(slice_start)
        .bind(slice_end)
        .bind(variant)
        .bind(group_id)
        .bind(flag_id)
        .execute(&**db)
        .await?;
        if res.rows_affected() == 0 {
            sqlx::query(
                "INSERT INTO experiment_group_flags (group_id, flag_id, slice_start, slice_end, variant) \
                 VALUES (?, ?, ?, ?, ?)",
            )
            .bind(group_id)
            .bind(flag_id)
            .bind(slice_start)
            .bind(slice_end)
            .bind(variant)
            .execute(&**db)
            .await?;
        }
        Ok(())
    }

    pub async fn delete(db: &DbPool, group_id: &str, flag_id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "DELETE FROM experiment_group_flags WHERE group_id = ? AND flag_id = ?",
        )
        .bind(group_id)
        .bind(flag_id)
        .execute(&**db)
        .await?;
        Ok(res.rows_affected() > 0)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConversionEvent {
    pub id: String,
    pub project_id: String,
    pub environment_id: String,
    pub flag_id: String,
    pub event_name: String,
    pub context_hash: String,
    pub variant_seen: Option<String>,
    pub received_at: DateTime<Utc>,
}

impl ConversionEvent {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(ConversionEvent {
            id: row.try_get("id")?,
            project_id: row.try_get("project_id")?,
            environment_id: row.try_get("environment_id")?,
            flag_id: row.try_get("flag_id")?,
            event_name: row.try_get("event_name")?,
            context_hash: row.try_get("context_hash")?,
            variant_seen: row.try_get("variant_seen")?,
            received_at: read_dt_pub(row, "received_at")?,
        })
    }

    pub async fn insert(
        db: &DbPool,
        project_id: &str,
        environment_id: &str,
        flag_id: &str,
        event_name: &str,
        context_hash: &str,
        variant_seen: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        sqlx::query(
            "INSERT INTO conversion_events \
             (id, project_id, environment_id, flag_id, event_name, context_hash, variant_seen, received_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(project_id)
        .bind(environment_id)
        .bind(flag_id)
        .bind(event_name)
        .bind(context_hash)
        .bind(variant_seen)
        .bind(&now)
        .execute(&**db)
        .await?;
        Ok(())
    }

    /// Count conversion events grouped by `variant_seen` for a flag/env in a
    /// given time range, optionally filtered by event name.
    pub async fn count_by_variant(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
        event_name: &str,
        since_iso: &str,
    ) -> Result<Vec<(Option<String>, i64)>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT variant_seen, COUNT(*) AS cnt FROM conversion_events \
             WHERE flag_id = ? AND environment_id = ? AND event_name = ? AND received_at >= ? \
             GROUP BY variant_seen",
        )
        .bind(flag_id)
        .bind(environment_id)
        .bind(event_name)
        .bind(since_iso)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            let v: Option<String> = r.try_get("variant_seen")?;
            let c: i64 = r.try_get("cnt")?;
            out.push((v, c));
        }
        Ok(out)
    }
}
