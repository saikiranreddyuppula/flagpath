//! Downsampled per-evaluation exposure records.
//!
//! The SDK fires evaluation events into `/sdk/v1/events`; that handler does two
//! things with each event: (a) increments aggregate counters in
//! `flag_eval_stats` and per-variant counters in `flag_eval_variant_stats`,
//! and (b) keeps a *sample* of full exposure rows here so the dashboard can
//! show recent traffic + which rule fired without storing every single
//! evaluation. The sampling decision is made by the events handler; this
//! model is the dumb persistence layer.
//!
//! Context is never stored verbatim — only a caller-supplied SHA-256 hex
//! string (`context_hash`). That lets the UI surface "is this context
//! recurring?" without retaining PII.
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{new_id, now_iso, user::read_dt_pub};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExposureSample {
    pub id: String,
    pub flag_id: String,
    pub environment_id: String,
    pub variant: String,
    pub context_hash: String,
    pub reason_kind: Option<String>,
    pub rule_id: Option<String>,
    pub evaluated_at: DateTime<Utc>,
}

impl ExposureSample {
    fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(ExposureSample {
            id: row.try_get("id")?,
            flag_id: row.try_get("flag_id")?,
            environment_id: row.try_get("environment_id")?,
            variant: row.try_get("variant")?,
            context_hash: row.try_get("context_hash")?,
            reason_kind: row.try_get("reason_kind")?,
            rule_id: row.try_get("rule_id")?,
            evaluated_at: read_dt_pub(row, "evaluated_at")?,
        })
    }

    /// Insert a new exposure row. `evaluated_at` defaults to "now" when None.
    pub async fn insert(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
        variant: &str,
        context_hash: &str,
        reason_kind: Option<&str>,
        rule_id: Option<&str>,
        evaluated_at: Option<&str>,
    ) -> Result<String, sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        let ts = evaluated_at.unwrap_or(&now);
        sqlx::query(
            "INSERT INTO exposure_samples \
             (id, flag_id, environment_id, variant, context_hash, reason_kind, rule_id, evaluated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(flag_id)
        .bind(environment_id)
        .bind(variant)
        .bind(context_hash)
        .bind(reason_kind)
        .bind(rule_id)
        .bind(ts)
        .execute(&**db)
        .await?;
        Ok(id)
    }

    /// Return the most recent exposures for a flag, optionally scoped to a
    /// single environment and to rows newer than `since`. Ordered by
    /// `evaluated_at DESC`.
    pub async fn list_for_flag(
        db: &DbPool,
        flag_id: &str,
        environment_id: Option<&str>,
        since: Option<&str>,
        limit: i64,
    ) -> Result<Vec<ExposureSample>, sqlx::Error> {
        let mut sql = String::from(
            "SELECT id, flag_id, environment_id, variant, context_hash, reason_kind, rule_id, evaluated_at \
             FROM exposure_samples WHERE flag_id = ?",
        );
        if environment_id.is_some() {
            sql.push_str(" AND environment_id = ?");
        }
        if since.is_some() {
            sql.push_str(" AND evaluated_at >= ?");
        }
        sql.push_str(" ORDER BY evaluated_at DESC LIMIT ?");

        let mut q = sqlx::query(&sql).bind(flag_id);
        if let Some(env_id) = environment_id {
            q = q.bind(env_id);
        }
        if let Some(s) = since {
            q = q.bind(s);
        }
        q = q.bind(limit);
        let rows = q.fetch_all(&**db).await?;
        rows.iter().map(ExposureSample::from_row).collect()
    }

    /// Total exposures by variant for a flag/env since `since`. Used to render
    /// pie-chart variant distribution in the dashboard. Returned as a Vec of
    /// `(variant, count)` pairs sorted by count desc.
    pub async fn count_by_variant(
        db: &DbPool,
        flag_id: &str,
        environment_id: Option<&str>,
        since: Option<&str>,
    ) -> Result<Vec<(String, i64)>, sqlx::Error> {
        let mut sql = String::from(
            "SELECT variant, COUNT(*) AS c FROM exposure_samples WHERE flag_id = ?",
        );
        if environment_id.is_some() {
            sql.push_str(" AND environment_id = ?");
        }
        if since.is_some() {
            sql.push_str(" AND evaluated_at >= ?");
        }
        sql.push_str(" GROUP BY variant ORDER BY c DESC");

        let mut q = sqlx::query(&sql).bind(flag_id);
        if let Some(env_id) = environment_id {
            q = q.bind(env_id);
        }
        if let Some(s) = since {
            q = q.bind(s);
        }
        let rows = q.fetch_all(&**db).await?;
        rows.iter()
            .map(|r| {
                let variant: String = r.try_get("variant")?;
                let c: i64 = r.try_get("c")?;
                Ok((variant, c))
            })
            .collect()
    }

    /// Used by the events handler to decide whether to sample. Returns the
    /// number of stored exposures for this flag in the given environment.
    pub async fn count_for_flag_env(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
    ) -> Result<i64, sqlx::Error> {
        let row = sqlx::query(
            "SELECT COUNT(*) AS c FROM exposure_samples WHERE flag_id = ? AND environment_id = ?",
        )
        .bind(flag_id)
        .bind(environment_id)
        .fetch_one(&**db)
        .await?;
        row.try_get::<i64, _>("c")
    }
}
