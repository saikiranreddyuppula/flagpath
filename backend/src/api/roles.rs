//! `/roles/*` — RBAC role CRUD. See docs/RBAC_SPEC.md.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::Role;
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/roles", get(list).post(create))
        .route(
            "/roles/:id",
            axum::routing::get(get_one)
                .patch(update)
                .delete(delete),
        )
}

fn redact(r: &Role) -> serde_json::Value {
    json!({
        "id": r.id,
        "key": r.key,
        "name": r.name,
        "description": r.description,
        "is_system": r.is_system,
        "permissions": r.permissions,
        "created_at": r.created_at,
        "updated_at": r.updated_at,
    })
}

async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_permission("role:read")?;
    let roles = Role::list(state.db()).await.map_err(ApiError::from)?;
    let items: Vec<serde_json::Value> = roles.iter().map(redact).collect();
    Ok(Json(json!({ "items": items, "next_cursor": serde_json::Value::Null })))
}

#[derive(Debug, Deserialize)]
pub struct CreateRoleBody {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub permissions: Vec<String>,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateRoleBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    user.require_permission("role:create")?;
    if body.key.trim().is_empty() {
        return Err(ApiError::validation("role_key_required"));
    }
    if body.name.trim().is_empty() {
        return Err(ApiError::validation("role_name_required"));
    }
    if Role::get_by_key(state.db(), &body.key)
        .await
        .map_err(ApiError::from)?
        .is_some()
    {
        return Err(ApiError::conflict("role_key_taken"));
    }
    let role = Role::create(
        state.db(),
        &body.key,
        &body.name,
        body.description.as_deref(),
        false,
        &body.permissions,
    )
    .await
    .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "role.created",
        "role",
        Some(&role.id),
        None,
        None,
        json!({ "key": role.key, "permissions": role.permissions }),
    )
    .await;
    Ok((StatusCode::CREATED, Json(redact(&role))))
}

async fn get_one(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_permission("role:read")?;
    let role = Role::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(redact(&role)))
}

#[derive(Debug, Deserialize)]
pub struct UpdateRoleBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<Option<String>>,
    #[serde(default)]
    pub permissions: Option<Vec<String>>,
}

async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateRoleBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_permission("role:update")?;
    let existing = Role::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if existing.key == "admin" {
        return Err(ApiError::role_protected());
    }
    let desc_arg = body.description.as_ref().map(|d| d.as_deref());
    let perms_arg: Option<&[String]> = body.permissions.as_deref();
    let updated = Role::update(
        state.db(),
        &id,
        body.name.as_deref(),
        desc_arg,
        perms_arg,
    )
    .await
    .map_err(ApiError::from)?
    .ok_or(ApiError::not_found())?;
    audit::log(
        &state,
        Some(&user.id),
        "role.updated",
        "role",
        Some(&updated.id),
        None,
        None,
        json!({ "permissions": updated.permissions }),
    )
    .await;
    Ok(Json(redact(&updated)))
}

async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    user.require_permission("role:delete")?;
    let existing = Role::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if existing.key == "admin" {
        return Err(ApiError::role_protected());
    }
    // Non-admin roles are removable even when assigned. Deleting the role first
    // would leave stale memberships because the MVP schema intentionally avoids
    // driver-specific FK cascades under sqlx::Any, so clear memberships here.
    sqlx::query("DELETE FROM user_roles WHERE role_id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    Role::delete(state.db(), &id).await.map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "role.deleted",
        "role",
        Some(&id),
        None,
        None,
        json!({ "key": existing.key }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}
