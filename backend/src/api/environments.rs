use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, patch};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::api::projects::is_valid_slug;
use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{new_id, now_iso, Environment, Flag, Project};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/projects/:id/environments",
            get(list).post(create),
        )
        .route(
            "/environments/:id",
            patch(update).delete(delete),
        )
}

async fn list(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(project_id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;

    let items = Environment::list_for_project(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?;
    Ok(Json(json!({ "items": items })))
}

#[derive(Debug, Deserialize)]
pub struct CreateEnvBody {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub require_approval: Option<bool>,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
    Json(body): Json<CreateEnvBody>,
) -> Result<(StatusCode, Json<Environment>), ApiError> {
    user.require_admin()?;

    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;

    if !is_valid_slug(&body.key) {
        return Err(ApiError::validation("env_key_invalid"));
    }

    if Environment::get_by_key(state.db(), &project_id, &body.key)
        .await
        .map_err(ApiError::from)?
        .is_some()
    {
        return Err(ApiError::conflict("conflict"));
    }

    let id = new_id();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO environments (id, project_id, key, name, color, require_approval, sort_order, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&body.key)
    .bind(&body.name)
    .bind(body.color.as_deref().unwrap_or("#94a3b8"))
    .bind(if body.require_approval.unwrap_or(false) { 1_i64 } else { 0_i64 })
    .bind(0_i64)
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    // Backfill FlagState rows for every existing flag in the project (F-20).
    let flags = Flag::list_for_project(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?;
    for f in flags {
        sqlx::query(
            "INSERT INTO flag_states (flag_id, environment_id, enabled, default_variant_override, rules, updated_at) \
             VALUES (?, ?, 0, NULL, '[]', ?)",
        )
        .bind(&f.id)
        .bind(&id)
        .bind(&now)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    }

    let env = Environment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "environment.created",
        "environment",
        Some(&env.id),
        Some(&project_id),
        Some(&env.id),
        json!({ "after": env }),
    )
    .await;

    Ok((StatusCode::CREATED, Json(env)))
}

#[derive(Debug, Deserialize)]
pub struct UpdateEnvBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub require_approval: Option<bool>,
}

async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateEnvBody>,
) -> Result<Json<Environment>, ApiError> {
    user.require_admin()?;

    let before = Environment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let name = body.name.unwrap_or_else(|| before.name.clone());
    let color = body.color.unwrap_or_else(|| before.color.clone());
    let require_approval = body.require_approval.unwrap_or(before.require_approval);

    sqlx::query(
        "UPDATE environments SET name = ?, color = ?, require_approval = ? WHERE id = ?",
    )
    .bind(&name)
    .bind(&color)
    .bind(if require_approval { 1_i64 } else { 0_i64 })
    .bind(&id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let after = Environment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "environment.updated",
        "environment",
        Some(&id),
        Some(&before.project_id),
        Some(&id),
        audit::diff_payload(json!(before), json!(after)),
    )
    .await;

    Ok(Json(after))
}

async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    user.require_admin()?;

    let before = Environment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let count = Environment::count_for_project(state.db(), &before.project_id)
        .await
        .map_err(ApiError::from)?;
    if count <= 1 {
        return Err(ApiError::conflict("last_environment"));
    }

    sqlx::query("DELETE FROM environments WHERE id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "environment.deleted",
        "environment",
        Some(&id),
        Some(&before.project_id),
        Some(&id),
        json!({ "before": before }),
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}
