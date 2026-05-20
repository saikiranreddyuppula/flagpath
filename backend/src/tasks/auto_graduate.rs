//! Auto-graduating rollout scheduler.
//!
//! Every minute, scan `scheduled_rollouts` for rows with
//! `action = 'graduate_rollout'` whose `scheduled_for` has passed. For each
//! one, advance the rule's variant weights one step toward the target,
//! persist the new weights into `flag_states.rules`, and either mark the
//! row complete (if every variant has reached its target) or schedule the
//! next step.

use std::time::Duration;

use serde_json::{json, Map, Value};
use sqlx::Row;

use crate::audit;
use crate::models::{new_id, now_iso, ScheduledRollout};
use crate::state::AppState;
use crate::webhooks_emit::{self, events};

const POLL_INTERVAL: Duration = Duration::from_secs(60);

pub async fn run(state: AppState) {
    let mut tick = tokio::time::interval(POLL_INTERVAL);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        tick.tick().await;
        if let Err(e) = run_once(&state).await {
            tracing::error!(error = %e, "auto_graduate tick failed");
        }
    }
}

pub async fn run_once(state: &AppState) -> anyhow::Result<()> {
    let now = now_iso();
    let rows = sqlx::query(
        "SELECT id FROM scheduled_rollouts \
         WHERE action = 'graduate_rollout' AND status = 'pending' AND scheduled_for <= ?",
    )
    .bind(&now)
    .fetch_all(&**state.db())
    .await?;
    for r in rows {
        let id: String = r.try_get("id")?;
        if let Err(e) = step_one(state, &id).await {
            tracing::warn!(id = %id, error = %e, "auto_graduate step failed");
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

async fn step_one(state: &AppState, id: &str) -> anyhow::Result<()> {
    let sr = ScheduledRollout::get(state.db(), id)
        .await?
        .ok_or_else(|| anyhow::anyhow!("scheduled rollout {id} not found"))?;

    let payload = sr.payload.clone();
    let rule_id = payload
        .get("rule_id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| anyhow::anyhow!("payload.rule_id missing"))?
        .to_string();
    let step_pct = payload
        .get("step_pct")
        .and_then(|v| v.as_i64())
        .unwrap_or(25);
    let step_interval = payload
        .get("step_interval_seconds")
        .and_then(|v| v.as_i64())
        .unwrap_or(3600);
    let target = payload
        .get("target_weights")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    let current = payload
        .get("current_weights")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();

    // Advance each variant weight toward its target by `step_pct`. A variant
    // present in target_weights but absent in current_weights starts at 0.
    let mut next = Map::new();
    let mut done = true;
    for (variant, t_v) in &target {
        let t = t_v.as_f64().unwrap_or(0.0);
        let c = current
            .get(variant)
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);
        let delta = (step_pct as f64).min((t - c).abs());
        let new_v = if (t - c).abs() <= step_pct as f64 {
            t
        } else if c < t {
            c + delta
        } else {
            c - delta
        };
        if (new_v - t).abs() > 0.5 {
            done = false;
        }
        next.insert(variant.clone(), json!(new_v.round()));
    }

    // Persist new weights into the matching rule.
    apply_weights_to_rule(state, &sr.flag_id, &sr.environment_id, &rule_id, &next).await?;

    if done {
        sqlx::query(
            "UPDATE scheduled_rollouts SET status = 'complete', fired_at = ? WHERE id = ?",
        )
        .bind(now_iso())
        .bind(id)
        .execute(&**state.db())
        .await?;
    } else {
        // Mark this row fired and queue the next step.
        sqlx::query(
            "UPDATE scheduled_rollouts SET status = 'fired', fired_at = ? WHERE id = ?",
        )
        .bind(now_iso())
        .bind(id)
        .execute(&**state.db())
        .await?;
        let next_time =
            chrono::Utc::now() + chrono::Duration::seconds(step_interval);
        let next_payload = json!({
            "flag_id": sr.flag_id,
            "env_id": sr.environment_id,
            "rule_id": rule_id,
            "target_weights": target,
            "current_weights": next,
            "step_pct": step_pct,
            "step_interval_seconds": step_interval,
        });
        let new_id = new_id();
        sqlx::query(
            "INSERT INTO scheduled_rollouts \
             (id, flag_id, environment_id, scheduled_for, action, payload, created_by_user_id, status, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
        )
        .bind(&new_id)
        .bind(&sr.flag_id)
        .bind(&sr.environment_id)
        .bind(next_time.to_rfc3339())
        .bind("graduate_rollout")
        .bind(next_payload.to_string())
        .bind(&sr.created_by_user_id)
        .bind(now_iso())
        .execute(&**state.db())
        .await?;
    }

    audit::log(
        state,
        Some(&sr.created_by_user_id),
        "scheduled_rollout.fired",
        "scheduled_rollout",
        Some(&sr.id),
        None,
        Some(&sr.environment_id),
        json!({
            "action": "graduate_rollout",
            "rule_id": rule_id,
            "applied_weights": next,
            "complete": done,
        }),
    )
    .await;
    webhooks_emit::emit(
        state,
        events::SCHEDULED_ROLLOUT_FIRED,
        None,
        json!({
            "scheduled_rollout_id": sr.id,
            "flag_id": sr.flag_id,
            "action": "graduate_rollout",
            "complete": done,
        }),
    );
    state.bump_etag(&sr.environment_id);
    state.notifier.notify_env(&sr.environment_id);
    Ok(())
}

async fn apply_weights_to_rule(
    state: &AppState,
    flag_id: &str,
    env_id: &str,
    rule_id: &str,
    weights: &Map<String, Value>,
) -> anyhow::Result<()> {
    let row = sqlx::query(
        "SELECT rules FROM flag_states WHERE flag_id = ? AND environment_id = ?",
    )
    .bind(flag_id)
    .bind(env_id)
    .fetch_optional(&**state.db())
    .await?;
    let rules_json: String = match row {
        Some(r) => r.try_get::<String, _>("rules").unwrap_or_else(|_| "[]".to_string()),
        None => "[]".to_string(),
    };
    let mut rules: Vec<Value> = serde_json::from_str(&rules_json).unwrap_or_default();
    let mut touched = false;
    for r in rules.iter_mut() {
        if r.get("id").and_then(|v| v.as_str()) == Some(rule_id) {
            if let Some(obj) = r.as_object_mut() {
                let mut rollout = obj
                    .get("rollout")
                    .and_then(|v| v.as_object())
                    .cloned()
                    .unwrap_or_default();
                rollout.insert("weights".to_string(), Value::Object(weights.clone()));
                obj.insert("rollout".to_string(), Value::Object(rollout));
                touched = true;
            }
            break;
        }
    }
    if !touched {
        anyhow::bail!("rule {rule_id} not found in flag_state");
    }
    sqlx::query(
        "UPDATE flag_states SET rules = ?, updated_at = ? \
         WHERE flag_id = ? AND environment_id = ?",
    )
    .bind(serde_json::to_string(&rules).unwrap_or_else(|_| "[]".to_string()))
    .bind(now_iso())
    .bind(flag_id)
    .bind(env_id)
    .execute(&**state.db())
    .await?;
    Ok(())
}
