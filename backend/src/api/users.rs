//! `/users/*` admin user CRUD.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use tracing::info;

use crate::audit;
use crate::auth::password;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{CreateUser, Role, UpdateUser, User, UserRole};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/users", get(list).post(create))
        .route(
            "/users/:id",
            axum::routing::patch(update).delete(delete),
        )
        .route("/users/:id/reset-password", post(reset_password))
        .route("/users/:id/activate", post(activate))
        .route("/users/:id/deactivate", post(deactivate))
        .route(
            "/users/:id/roles",
            get(list_user_roles).post(assign_user_role),
        )
        .route(
            "/users/:id/roles/:role_id",
            axum::routing::delete(unassign_user_role),
        )
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    pub cursor: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
}

async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_admin()?;
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let users = User::list(state.db(), limit).await.map_err(ApiError::from)?;
    let items: Vec<serde_json::Value> = users.iter().map(redact).collect();
    Ok(Json(
        json!({ "items": items, "next_cursor": serde_json::Value::Null }),
    ))
}

#[derive(Debug, Deserialize)]
pub struct CreateUserBody {
    pub email: String,
    #[serde(default)]
    pub name: Option<String>,
    pub role: String,
    #[serde(default)]
    pub initial_password: Option<String>,
    #[serde(default)]
    pub send_invite: Option<bool>,
}

async fn create(
    State(state): State<AppState>,
    actor: AuthUser,
    Json(body): Json<CreateUserBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    actor.require_admin()?;

    if body.email.trim().is_empty() {
        return Err(ApiError::validation("email_required"));
    }
    if !matches!(body.role.as_str(), "admin" | "member") {
        return Err(ApiError::validation("role_invalid"));
    }
    if User::get_by_email(state.db(), &body.email)
        .await
        .map_err(ApiError::from)?
        .is_some()
    {
        return Err(ApiError::conflict("email_taken"));
    }

    let plaintext = match &body.initial_password {
        Some(p) if !p.is_empty() => p.clone(),
        _ => password::random_password(16),
    };
    let hash = password::hash(&plaintext)
        .map_err(|e| ApiError::internal(format!("hash:{e}")))?;

    let user = User::create(
        state.db(),
        CreateUser {
            email: body.email.clone(),
            role: body.role.clone(),
            initial_password_hash: hash,
            must_change_password: true,
            name: body.name.clone(),
        },
    )
    .await
    .map_err(ApiError::from)?;

    if !body.send_invite.unwrap_or(false) {
        info!(
            "Invited user {} (role={}) — temporary password: {}",
            user.email, user.role, plaintext
        );
    } else {
        info!(
            "Invited user {} (role={}) — TODO: email integration; password not yet delivered",
            user.email, user.role,
        );
    }

    audit::log(
        &state,
        Some(&actor.id),
        "user.invited",
        "user",
        Some(&user.id),
        None,
        None,
        json!({ "email": user.email, "role": user.role }),
    )
    .await;

    Ok((StatusCode::CREATED, Json(json!({ "user": redact(&user) }))))
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
}

async fn update(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateUserBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    actor.require_admin()?;
    let before = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    if let Some(role) = &body.role {
        if !matches!(role.as_str(), "admin" | "member") {
            return Err(ApiError::validation("role_invalid"));
        }
        if before.role == "admin" && role != "admin" {
            let admins = User::admin_count(state.db()).await.map_err(ApiError::from)?;
            if admins <= 1 {
                return Err(ApiError::conflict("last_admin"));
            }
        }
    }

    let after = User::update(
        state.db(),
        &id,
        UpdateUser {
            name: body.name,
            role: body.role.clone(),
            theme: None,
        },
    )
    .await
    .map_err(ApiError::from)?
    .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&actor.id),
        "user.role_changed",
        "user",
        Some(&id),
        None,
        None,
        audit::diff_payload(json!({ "role": before.role }), json!({ "role": after.role })),
    )
    .await;

    Ok(Json(json!({ "user": redact(&after) })))
}

/// Hard delete is gone in the RBAC era — users are deactivated instead.
/// We keep the DELETE route mounted so misbehaving clients get a clear 405
/// pointing them at the new flow.
async fn delete(
    State(_state): State<AppState>,
    _actor: AuthUser,
    Path(_id): Path<String>,
) -> Result<StatusCode, ApiError> {
    Err(ApiError::method_not_allowed(
        "Users are deactivated, not deleted. POST /users/:id/deactivate.",
    ))
}

async fn deactivate(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    actor.require_permission("user:update")?;
    let target = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if target.id == actor.id {
        return Err(ApiError::conflict("self_deactivate"));
    }
    if target.role == "admin" {
        let admins = User::admin_count(state.db()).await.map_err(ApiError::from)?;
        if admins <= 1 {
            return Err(ApiError::conflict("last_admin"));
        }
    }
    User::set_inactive(state.db(), &id).await.map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&actor.id),
        "user.deactivated",
        "user",
        Some(&id),
        None,
        None,
        json!({ "email": target.email }),
    )
    .await;
    let updated = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(json!({ "user": redact(&updated) })))
}

async fn activate(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    actor.require_permission("user:update")?;
    let target = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    User::set_active(state.db(), &id).await.map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&actor.id),
        "user.activated",
        "user",
        Some(&id),
        None,
        None,
        json!({ "email": target.email }),
    )
    .await;
    let updated = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(json!({ "user": redact(&updated) })))
}

async fn list_user_roles(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    actor.require_permission("user:read")?;
    let _user = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let roles = UserRole::roles_for_user(state.db(), &id)
        .await
        .map_err(ApiError::from)?;
    let items: Vec<serde_json::Value> = roles
        .iter()
        .map(|r| {
            json!({
                "id": r.id,
                "key": r.key,
                "name": r.name,
                "is_system": r.is_system,
                "permissions": r.permissions,
            })
        })
        .collect();
    Ok(Json(json!({ "items": items })))
}

#[derive(Debug, Deserialize)]
pub struct AssignRoleBody {
    #[serde(alias = "roleId")]
    pub role_id: String,
}

async fn assign_user_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<AssignRoleBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    actor.require_permission("user:update")?;
    let _user = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let role = Role::get(state.db(), &body.role_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    UserRole::assign(state.db(), &id, &role.id)
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&actor.id),
        "user.role_assigned",
        "user",
        Some(&id),
        None,
        None,
        json!({ "role_key": role.key, "role_id": role.id }),
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "role": { "id": role.id, "key": role.key, "name": role.name } })),
    ))
}

async fn unassign_user_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path((id, role_id)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    actor.require_permission("user:update")?;
    let target = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    // Last-admin guard: refuse to strip the admin role from the only user
    // currently in it.
    let role = Role::get(state.db(), &role_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if role.key == "admin" {
        let admin_users = UserRole::user_count_for_role(state.db(), &role.id)
            .await
            .map_err(ApiError::from)?;
        if admin_users <= 1 {
            return Err(ApiError::conflict("last_admin"));
        }
    }
    let removed = UserRole::unassign(state.db(), &id, &role_id)
        .await
        .map_err(ApiError::from)?;
    if !removed {
        return Err(ApiError::not_found());
    }
    audit::log(
        &state,
        Some(&actor.id),
        "user.role_unassigned",
        "user",
        Some(&id),
        None,
        None,
        json!({ "role_key": role.key, "user_email": target.email }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn reset_password(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    actor.require_admin()?;
    let target = User::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let plaintext = password::random_password(16);
    let hash = password::hash(&plaintext)
        .map_err(|e| ApiError::internal(format!("hash:{e}")))?;
    User::set_password(state.db(), &id, &hash, true)
        .await
        .map_err(ApiError::from)?;

    info!(
        "Admin {} reset password for {} — temporary password: {}",
        actor.id, target.email, plaintext
    );

    audit::log(
        &state,
        Some(&actor.id),
        "user.password_reset",
        "user",
        Some(&id),
        None,
        None,
        json!({ "email": target.email }),
    )
    .await;

    Ok(Json(json!({ "ok": true })))
}

fn redact(u: &User) -> serde_json::Value {
    json!({
        "id": u.id,
        "email": u.email,
        "role": u.role,
        "is_active": u.is_active,
        "deactivated_at": u.deactivated_at,
        "must_change_password": u.must_change_password,
        "name": u.name,
        "theme": u.theme,
        "created_at": u.created_at,
        "last_login_at": u.last_login_at,
    })
}
