use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    now_iso,
    user::{read_bool_pub, read_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlagState {
    pub flag_id: String,
    pub environment_id: String,
    pub enabled: bool,
    pub default_variant_override: Option<String>,
    pub rules: Vec<Value>,
    pub updated_at: DateTime<Utc>,
}

impl FlagState {
    pub fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let rules_s: String = row.try_get("rules")?;
        Ok(FlagState {
            flag_id: row.try_get("flag_id")?,
            environment_id: row.try_get("environment_id")?,
            enabled: read_bool_pub(row, "enabled")?,
            default_variant_override: row.try_get("default_variant_override")?,
            rules: serde_json::from_str::<Vec<Value>>(&rules_s).unwrap_or_default(),
            updated_at: read_dt_pub(row, "updated_at")?,
        })
    }

    pub async fn for_env(
        db: &DbPool,
        environment_id: &str,
    ) -> Result<Vec<FlagState>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT flag_id, environment_id, enabled, default_variant_override, rules, updated_at \
             FROM flag_states WHERE environment_id = ?",
        )
        .bind(environment_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(FlagState::from_row).collect()
    }

    pub async fn for_flag(db: &DbPool, flag_id: &str) -> Result<Vec<FlagState>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT flag_id, environment_id, enabled, default_variant_override, rules, updated_at \
             FROM flag_states WHERE flag_id = ?",
        )
        .bind(flag_id)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(FlagState::from_row).collect()
    }

    /// Get the per-env state for a flag. If the row is missing for any reason
    /// (env created before flag, or vice versa) returns a zero-valued state
    /// instead of an error so the caller can still serialise it.
    pub async fn get(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
    ) -> Result<FlagState, sqlx::Error> {
        let row = sqlx::query(
            "SELECT flag_id, environment_id, enabled, default_variant_override, rules, updated_at \
             FROM flag_states WHERE flag_id = ? AND environment_id = ?",
        )
        .bind(flag_id)
        .bind(environment_id)
        .fetch_optional(&**db)
        .await?;
        match row.as_ref() {
            Some(r) => FlagState::from_row(r),
            None => Ok(FlagState {
                flag_id: flag_id.to_string(),
                environment_id: environment_id.to_string(),
                enabled: false,
                default_variant_override: None,
                rules: Vec::new(),
                updated_at: Utc::now(),
            }),
        }
    }

    pub async fn try_get(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
    ) -> Result<Option<FlagState>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT flag_id, environment_id, enabled, default_variant_override, rules, updated_at \
             FROM flag_states WHERE flag_id = ? AND environment_id = ?",
        )
        .bind(flag_id)
        .bind(environment_id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(FlagState::from_row).transpose()
    }

    pub async fn upsert_default(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO flag_states \
             (flag_id, environment_id, enabled, default_variant_override, rules, updated_at) \
             VALUES (?, ?, ?, NULL, '[]', ?)",
        )
        .bind(flag_id)
        .bind(environment_id)
        .bind(0_i64)
        .bind(now_iso())
        .execute(&**db)
        .await
        .ok();
        Ok(())
    }

    pub async fn set_enabled(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
        enabled: bool,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE flag_states SET enabled = ?, updated_at = ? \
             WHERE flag_id = ? AND environment_id = ?",
        )
        .bind(if enabled { 1_i64 } else { 0_i64 })
        .bind(now_iso())
        .bind(flag_id)
        .bind(environment_id)
        .execute(&**db)
        .await?;
        Ok(())
    }

    pub async fn set_targeting(
        db: &DbPool,
        flag_id: &str,
        environment_id: &str,
        default_variant_override: Option<&str>,
        rules: &Vec<Value>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE flag_states \
             SET default_variant_override = ?, rules = ?, updated_at = ? \
             WHERE flag_id = ? AND environment_id = ?",
        )
        .bind(default_variant_override)
        .bind(serde_json::to_string(rules).unwrap_or_else(|_| "[]".into()))
        .bind(now_iso())
        .bind(flag_id)
        .bind(environment_id)
        .execute(&**db)
        .await?;
        Ok(())
    }
}
