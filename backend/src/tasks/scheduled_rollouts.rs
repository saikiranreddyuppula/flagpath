//! Polls every 30s for `pending` scheduled_rollouts whose `scheduled_for`
//! has passed and applies them. Best-effort: a row that fails to apply is
//! marked `failed` with the error in `scheduled_rollouts.error` so the
//! human operator can investigate without blocking the queue.

use std::time::Duration;

use sqlx::Row;

use crate::audit;
use crate::models::{now_iso, ScheduledRollout};
use crate::state::AppState;
use crate::webhooks_emit::{self, events};

const POLL_INTERVAL: Duration = Duration::from_secs(30);

pub async fn run(state: AppState) {
    let mut tick = tokio::time::interval(POLL_INTERVAL);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        tick.tick().await;
        if let Err(e) = run_once(&state).await {
            tracing::error!(error = %e, "scheduled_rollouts tick failed");
        }
    }
}

pub async fn run_once(state: &AppState) -> anyhow::Result<()> {
    let now = now_iso();
    let rows = sqlx::query(
        "SELECT id FROM scheduled_rollouts WHERE status = 'pending' AND scheduled_for <= ?",
    )
    .bind(&now)
    .fetch_all(&**state.db())
    .await?;
    for r in rows {
        let id: String = r.try_get("id")?;
        if let Err(e) = apply_one(state, &id).await {
            tracing::warn!(id = %id, error = %e, "scheduled rollout apply failed");
            let _ = sqlx::query(
                "UPDATE scheduled_rollouts SET status = 'failed', error = ? WHERE id = ?",
            )
            .bind(e.to_string())
            .bind(&id)
            .execute(&**state.db())
            .await;
        }
    }
    Ok(())
}

async fn apply_one(state: &AppState, id: &str) -> anyhow::Result<()> {
    let sr = ScheduledRollout::get(state.db(), id)
        .await?
        .ok_or_else(|| anyhow::anyhow!("scheduled rollout {id} not found"))?;

    let payload: serde_json::Value = sr.payload.clone();

    match sr.action.as_str() {
        "toggle" => {
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or_else(|| anyhow::anyhow!("toggle payload missing 'enabled'"))?;
            sqlx::query(
                "UPDATE flag_states SET enabled = ?, updated_at = ? WHERE flag_id = ? AND environment_id = ?",
            )
            .bind(if enabled { 1_i64 } else { 0_i64 })
            .bind(now_iso())
            .bind(&sr.flag_id)
            .bind(&sr.environment_id)
            .execute(&**state.db())
            .await?;
        }
        "targeting" | "targeting_update" => {
            let rules_json = payload
                .get("rules")
                .cloned()
                .unwrap_or(serde_json::json!([]));
            let dvo = payload
                .get("default_variant_override")
                .and_then(|v| v.as_str())
                .map(String::from);
            sqlx::query(
                "UPDATE flag_states SET rules = ?, default_variant_override = ?, updated_at = ? \
                 WHERE flag_id = ? AND environment_id = ?",
            )
            .bind(serde_json::to_string(&rules_json).unwrap_or_else(|_| "[]".to_string()))
            .bind(&dvo)
            .bind(now_iso())
            .bind(&sr.flag_id)
            .bind(&sr.environment_id)
            .execute(&**state.db())
            .await?;
        }
        other => {
            anyhow::bail!("unknown scheduled rollout action: {other}");
        }
    }

    sqlx::query(
        "UPDATE scheduled_rollouts SET status = 'fired', fired_at = ? WHERE id = ?",
    )
    .bind(now_iso())
    .bind(id)
    .execute(&**state.db())
    .await?;

    audit::log(
        state,
        Some(&sr.created_by_user_id),
        "scheduled_rollout.fired",
        "scheduled_rollout",
        Some(&sr.id),
        None,
        Some(&sr.environment_id),
        serde_json::json!({ "action": sr.action, "payload": payload }),
    )
    .await;
    webhooks_emit::emit(
        state,
        events::SCHEDULED_ROLLOUT_FIRED,
        None,
        serde_json::json!({ "scheduled_rollout_id": sr.id, "flag_id": sr.flag_id }),
    );
    state.bump_etag(&sr.environment_id);
    state.notifier.notify_env(&sr.environment_id);
    Ok(())
}
