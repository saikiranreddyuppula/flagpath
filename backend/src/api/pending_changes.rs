use std::collections::HashMap;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{now_iso, Environment, Flag, FlagState, PendingChange, Project, User};
use crate::state::AppState;
use crate::webhooks_emit::{self, events};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/pending-changes", get(list))
        .route("/pending-changes/:id", axum::routing::delete(cancel))
        .route("/pending-changes/:id/approve", post(approve))
        .route("/pending-changes/:id/reject", post(reject))
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub environment_id: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
}

async fn list(
    State(state): State<AppState>,
    _user: AuthUser,
    Query(q): Query<ListQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let items = PendingChange::list(
        state.db(),
        q.status.as_deref(),
        q.project_id.as_deref(),
        q.environment_id.as_deref(),
        q.limit.unwrap_or(50).clamp(1, 200),
    )
    .await
    .map_err(ApiError::from)?;

    // Deduplicate the foreign-key lookups so a 50-row inbox doesn't run 200
    // single-row queries. For typical inbox sizes the totals are tiny but
    // this keeps things fast on bigger backlogs.
    let mut flags: HashMap<String, Flag> = HashMap::new();
    let mut envs: HashMap<String, Environment> = HashMap::new();
    let mut users: HashMap<String, User> = HashMap::new();
    let mut projects: HashMap<String, Project> = HashMap::new();

    for pc in &items {
        if !flags.contains_key(&pc.flag_id) {
            if let Ok(Some(f)) = Flag::get(state.db(), &pc.flag_id).await {
                flags.insert(pc.flag_id.clone(), f);
            }
        }
        if !envs.contains_key(&pc.environment_id) {
            if let Ok(Some(e)) = Environment::get(state.db(), &pc.environment_id).await {
                envs.insert(pc.environment_id.clone(), e);
            }
        }
        if !users.contains_key(&pc.requested_by_user_id) {
            if let Ok(Some(u)) = User::get(state.db(), &pc.requested_by_user_id).await {
                users.insert(pc.requested_by_user_id.clone(), u);
            }
        }
        if let Some(reviewer_id) = pc.reviewer_user_id.as_ref() {
            if !users.contains_key(reviewer_id) {
                if let Ok(Some(u)) = User::get(state.db(), reviewer_id).await {
                    users.insert(reviewer_id.clone(), u);
                }
            }
        }
        if let Some(f) = flags.get(&pc.flag_id) {
            if !projects.contains_key(&f.project_id) {
                if let Ok(Some(p)) = Project::get(state.db(), &f.project_id).await {
                    projects.insert(f.project_id.clone(), p);
                }
            }
        }
    }

    let mut out = Vec::with_capacity(items.len());
    for pc in items {
        let mut v = serde_json::to_value(&pc).unwrap_or(Value::Null);
        if let Some(obj) = v.as_object_mut() {
            if let Some(f) = flags.get(&pc.flag_id) {
                obj.insert("flag_key".into(), json!(f.key));
                obj.insert("flag_name".into(), json!(f.name));
                if let Some(p) = projects.get(&f.project_id) {
                    obj.insert("project_id".into(), json!(p.id));
                    obj.insert("project_key".into(), json!(p.key));
                    obj.insert("project_name".into(), json!(p.name));
                }
            }
            if let Some(e) = envs.get(&pc.environment_id) {
                obj.insert("environment_key".into(), json!(e.key));
                obj.insert("environment_name".into(), json!(e.name));
                obj.insert("environment_color".into(), json!(e.color));
            }
            if let Some(u) = users.get(&pc.requested_by_user_id) {
                obj.insert("requested_by_email".into(), json!(u.email));
                if let Some(n) = &u.name {
                    obj.insert("requested_by_name".into(), json!(n));
                }
            }
            if let Some(reviewer_id) = pc.reviewer_user_id.as_ref() {
                if let Some(u) = users.get(reviewer_id) {
                    obj.insert("reviewer_email".into(), json!(u.email));
                    if let Some(n) = &u.name {
                        obj.insert("reviewer_name".into(), json!(n));
                    }
                }
            }
        }
        out.push(v);
    }

    Ok(Json(json!({ "items": out, "next_cursor": Value::Null })))
}

async fn approve(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let pc = PendingChange::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if pc.status != "pending" {
        return Err(ApiError::conflict("conflict"));
    }
    if pc.requested_by_user_id == user.id {
        return Err(ApiError::conflict("self_approval"));
    }

    apply_pending(&state, &pc).await?;

    let now = now_iso();
    sqlx::query(
        "UPDATE pending_changes SET status = 'approved', reviewer_user_id = ?, reviewed_at = ?, applied_at = ? WHERE id = ?",
    )
    .bind(&user.id)
    .bind(&now)
    .bind(&now)
    .bind(&id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&pc.requested_by_user_id),
        match pc.action.as_str() {
            "flag.toggle" => "flag.toggle",
            "flag.targeting" => "flag.targeting",
            other => other,
        },
        "flag",
        Some(&pc.flag_id),
        None,
        Some(&pc.environment_id),
        json!({
            "before": pc.before_payload,
            "after": pc.payload,
            "meta": { "reviewer": user.id, "pending_change_id": pc.id },
        }),
    )
    .await;
    audit::log(
        &state,
        Some(&user.id),
        "pending_change.approved",
        "pending_change",
        Some(&pc.id),
        None,
        Some(&pc.environment_id),
        json!({ "reviewer": user.id }),
    )
    .await;
    webhooks_emit::emit(
        &state,
        events::PENDING_CHANGE_APPROVED,
        None,
        json!({ "pending_change_id": pc.id, "reviewer": user.id }),
    );
    state.bump_etag(&pc.environment_id);
    state.notifier.notify_env(&pc.environment_id);

    let after = PendingChange::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(json!({ "pending_change": after })))
}

#[derive(Debug, Deserialize)]
pub struct RejectBody {
    pub reason: String,
}

async fn reject(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<RejectBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let pc = PendingChange::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if pc.status != "pending" {
        return Err(ApiError::conflict("conflict"));
    }
    if pc.requested_by_user_id == user.id {
        return Err(ApiError::conflict("self_approval"));
    }

    let now = now_iso();
    sqlx::query(
        "UPDATE pending_changes SET status = 'rejected', reviewer_user_id = ?, reviewed_at = ?, reject_reason = ? WHERE id = ?",
    )
    .bind(&user.id)
    .bind(&now)
    .bind(&body.reason)
    .bind(&id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "pending_change.rejected",
        "pending_change",
        Some(&pc.id),
        None,
        Some(&pc.environment_id),
        json!({ "reviewer": user.id, "reason": body.reason }),
    )
    .await;
    webhooks_emit::emit(
        &state,
        events::PENDING_CHANGE_REJECTED,
        None,
        json!({ "pending_change_id": pc.id, "reason": body.reason }),
    );

    let after = PendingChange::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(json!({ "pending_change": after })))
}

async fn cancel(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let pc = PendingChange::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if pc.status != "pending" {
        return Err(ApiError::conflict("conflict"));
    }
    let is_admin = user.role == "admin";
    if pc.requested_by_user_id != user.id && !is_admin {
        return Err(ApiError::forbidden());
    }
    sqlx::query("DELETE FROM pending_changes WHERE id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "pending_change.cancelled",
        "pending_change",
        Some(&id),
        None,
        Some(&pc.environment_id),
        json!({}),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// Apply a pending change to its target FlagState. Returns Ok on success;
/// errors here are surfaced to the approver who may try again.
pub(crate) async fn apply_pending(state: &AppState, pc: &PendingChange) -> Result<(), ApiError> {
    let payload: serde_json::Value =
        serde_json::from_str(&pc.payload).unwrap_or(serde_json::Value::Null);
    match pc.action.as_str() {
        "flag.toggle" => {
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or_else(|| ApiError::validation("payload_missing_enabled"))?;
            sqlx::query(
                "UPDATE flag_states SET enabled = ?, updated_at = ? WHERE flag_id = ? AND environment_id = ?",
            )
            .bind(if enabled { 1_i64 } else { 0_i64 })
            .bind(now_iso())
            .bind(&pc.flag_id)
            .bind(&pc.environment_id)
            .execute(&**state.db())
            .await
            .map_err(ApiError::from)?;
        }
        "flag.targeting" => {
            let rules_json = payload.get("rules").cloned().unwrap_or(serde_json::json!([]));
            let dvo = payload
                .get("default_variant_override")
                .and_then(|v| v.as_str())
                .map(String::from);
            sqlx::query(
                "UPDATE flag_states SET rules = ?, default_variant_override = ?, updated_at = ? \
                 WHERE flag_id = ? AND environment_id = ?",
            )
            .bind(serde_json::to_string(&rules_json).unwrap_or("[]".to_string()))
            .bind(&dvo)
            .bind(now_iso())
            .bind(&pc.flag_id)
            .bind(&pc.environment_id)
            .execute(&**state.db())
            .await
            .map_err(ApiError::from)?;
        }
        "flag.delete" => {
            sqlx::query("UPDATE flags SET archived = 1, updated_at = ? WHERE id = ?")
                .bind(now_iso())
                .bind(&pc.flag_id)
                .execute(&**state.db())
                .await
                .map_err(ApiError::from)?;
        }
        _ => return Err(ApiError::validation("unknown_action")),
    }
    // Bump cache after the apply; the caller will also bump but doing it
    // here is harmless and protects the worker code path.
    let _ = FlagState::get(state.db(), &pc.flag_id, &pc.environment_id)
        .await
        .map_err(ApiError::from)?;
    Ok(())
}
