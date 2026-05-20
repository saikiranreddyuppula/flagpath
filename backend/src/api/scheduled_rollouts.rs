use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::json;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{new_id, now_iso, Environment, Flag, ScheduledRollout};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/projects/:id/scheduled-rollouts",
            get(list_for_project),
        )
        .route("/scheduled-rollouts", get(list).post(create))
        .route(
            "/scheduled-rollouts/:id",
            axum::routing::delete(cancel),
        )
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    pub flag_id: Option<String>,
    #[serde(default)]
    pub environment_id: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
}

async fn list(
    State(state): State<AppState>,
    _user: AuthUser,
    Query(q): Query<ListQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let items = ScheduledRollout::list(
        state.db(),
        q.flag_id.as_deref(),
        q.environment_id.as_deref(),
        q.status.as_deref(),
        q.limit.unwrap_or(50).clamp(1, 200),
    )
    .await
    .map_err(ApiError::from)?;
    Ok(Json(json!({ "items": items, "next_cursor": serde_json::Value::Null })))
}

async fn list_for_project(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let items = ScheduledRollout::list_for_project(state.db(), &project_id, 200)
        .await
        .map_err(ApiError::from)?;
    let _ = user;
    Ok(Json(json!({ "items": items, "next_cursor": serde_json::Value::Null })))
}

#[derive(Debug, Deserialize)]
pub struct CreateBody {
    pub flag_id: String,
    pub environment_id: String,
    pub scheduled_for: String,
    pub action: String,
    pub payload: serde_json::Value,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateBody>,
) -> Result<(StatusCode, Json<ScheduledRollout>), ApiError> {
    let flag = Flag::get(state.db(), &body.flag_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let env = Environment::get(state.db(), &body.environment_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if env.project_id != flag.project_id {
        return Err(ApiError::not_found());
    }

    let when = DateTime::parse_from_rfc3339(&body.scheduled_for)
        .map_err(|_| ApiError::validation("scheduled_for_invalid"))?
        .with_timezone(&Utc);
    if when - Utc::now() < chrono::Duration::seconds(60) {
        return Err(ApiError::validation("scheduled_for_too_soon"));
    }
    if !matches!(body.action.as_str(), "toggle" | "targeting" | "targeting_update") {
        return Err(ApiError::validation("action_invalid"));
    }

    let id = new_id();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO scheduled_rollouts (id, flag_id, environment_id, scheduled_for, action, payload, created_by_user_id, status, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
    )
    .bind(&id)
    .bind(&body.flag_id)
    .bind(&body.environment_id)
    .bind(when.to_rfc3339())
    .bind(&body.action)
    .bind(serde_json::to_string(&body.payload).unwrap())
    .bind(&user.id)
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "scheduled_rollout.created",
        "scheduled_rollout",
        Some(&id),
        Some(&flag.project_id),
        Some(&env.id),
        json!({ "scheduled_for": body.scheduled_for, "action": body.action }),
    )
    .await;

    let row = ScheduledRollout::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok((StatusCode::CREATED, Json(row)))
}

async fn cancel(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let row = ScheduledRollout::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if row.status != "pending" {
        return Err(ApiError::conflict("conflict"));
    }
    sqlx::query("UPDATE scheduled_rollouts SET status = 'cancelled' WHERE id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "scheduled_rollout.cancelled",
        "scheduled_rollout",
        Some(&id),
        None,
        Some(&row.environment_id),
        json!({}),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}
