//! Stale flag detection.
//!
//! Runs once an hour. For each non-archived flag we recompute the
//! denormalised `last_evaluated_at` (max over `flag_eval_stats.last_evaluated_at`
//! across all envs) and decide whether the flag is stale.
//!
//! A flag is considered stale when both:
//!   - it has not been evaluated in `STALE_THRESHOLD_DAYS` days (or never, if
//!     `created_at` is also older than the threshold), AND
//!   - none of its per-env states have been updated in that same window.
//!
//! Transitions emit an audit entry (`flag.stale_detected` / `flag.stale_cleared`).
//! Threshold defaults to 30 days and can be overridden with
//! `FLAGSTONE_STALE_THRESHOLD_DAYS`.

use std::time::Duration;

use chrono::{DateTime, Utc};
use serde_json::json;
use sqlx::Row;

use crate::audit;
use crate::state::AppState;

const DEFAULT_STALE_THRESHOLD_DAYS: i64 = 30;
const SWEEP_INTERVAL: Duration = Duration::from_secs(60 * 60);

pub async fn run(state: AppState) {
    // Small initial delay so the task doesn't fight with seed_defaults/startup.
    tokio::time::sleep(Duration::from_secs(30)).await;
    loop {
        if let Err(e) = run_once(&state).await {
            tracing::error!(error = %e, "stale flag detection sweep failed");
        }
        tokio::time::sleep(SWEEP_INTERVAL).await;
    }
}

fn threshold_days() -> i64 {
    std::env::var("FLAGSTONE_STALE_THRESHOLD_DAYS")
        .ok()
        .and_then(|s| s.parse().ok())
        .filter(|d: &i64| *d > 0)
        .unwrap_or(DEFAULT_STALE_THRESHOLD_DAYS)
}

pub async fn run_once(state: &AppState) -> anyhow::Result<()> {
    let threshold = threshold_days();
    let now = Utc::now();
    let cutoff = now - chrono::Duration::days(threshold);

    let rows = sqlx::query(
        "SELECT id, project_id, key, created_at, stale_since FROM flags WHERE archived = 0",
    )
    .fetch_all(&**state.db())
    .await?;

    for row in rows {
        let flag_id: String = row.try_get("id").unwrap_or_default();
        let project_id: String = row.try_get("project_id").unwrap_or_default();
        let flag_key: String = row.try_get("key").unwrap_or_default();
        let created_at_str: String = row.try_get("created_at").unwrap_or_default();
        let stale_since: Option<String> = row.try_get("stale_since").ok().flatten();

        let last_eval = max_last_evaluated_at(state, &flag_id).await?;
        let last_state_update = max_state_update(state, &flag_id).await?;

        // Persist the denormalised last_evaluated_at regardless of staleness.
        let _ = sqlx::query("UPDATE flags SET last_evaluated_at = ? WHERE id = ?")
            .bind(last_eval.as_ref().map(|d| d.to_rfc3339()))
            .bind(&flag_id)
            .execute(&**state.db())
            .await;

        let created_at = parse_dt(&created_at_str);
        let recent_eval = last_eval.map(|d| d >= cutoff).unwrap_or(false);
        let recent_state = last_state_update.map(|d| d >= cutoff).unwrap_or(false);
        let recent_creation = created_at.map(|d| d >= cutoff).unwrap_or(false);

        // Stale = no recent eval AND no recent state change AND (created long
        // enough ago to be a meaningful signal).
        let is_stale = !recent_eval && !recent_state && !recent_creation;

        match (is_stale, stale_since.is_some()) {
            (true, false) => {
                let today = now.format("%Y-%m-%d").to_string();
                let _ = sqlx::query("UPDATE flags SET stale_since = ? WHERE id = ?")
                    .bind(&today)
                    .bind(&flag_id)
                    .execute(&**state.db())
                    .await;
                audit::log(
                    state,
                    None,
                    "flag.stale_detected",
                    "flag",
                    Some(&flag_id),
                    Some(&project_id),
                    None,
                    json!({
                        "flag_key": flag_key,
                        "stale_since": today,
                        "threshold_days": threshold,
                    }),
                )
                .await;
            }
            (false, true) => {
                let _ = sqlx::query("UPDATE flags SET stale_since = NULL WHERE id = ?")
                    .bind(&flag_id)
                    .execute(&**state.db())
                    .await;
                audit::log(
                    state,
                    None,
                    "flag.stale_cleared",
                    "flag",
                    Some(&flag_id),
                    Some(&project_id),
                    None,
                    json!({ "flag_key": flag_key }),
                )
                .await;
            }
            _ => {}
        }
    }

    Ok(())
}

async fn max_last_evaluated_at(
    state: &AppState,
    flag_id: &str,
) -> anyhow::Result<Option<DateTime<Utc>>> {
    let row = sqlx::query(
        "SELECT MAX(last_evaluated_at) AS m FROM flag_eval_stats WHERE flag_id = ?",
    )
    .bind(flag_id)
    .fetch_optional(&**state.db())
    .await?;
    let s: Option<String> = match row {
        Some(r) => r.try_get("m").ok().flatten(),
        None => None,
    };
    Ok(s.as_deref().and_then(parse_dt))
}

async fn max_state_update(state: &AppState, flag_id: &str) -> anyhow::Result<Option<DateTime<Utc>>> {
    let row = sqlx::query("SELECT MAX(updated_at) AS m FROM flag_states WHERE flag_id = ?")
        .bind(flag_id)
        .fetch_optional(&**state.db())
        .await?;
    let s: Option<String> = match row {
        Some(r) => r.try_get("m").ok().flatten(),
        None => None,
    };
    Ok(s.as_deref().and_then(parse_dt))
}

fn parse_dt(s: &str) -> Option<DateTime<Utc>> {
    if s.is_empty() {
        return None;
    }
    DateTime::parse_from_rfc3339(s)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}
