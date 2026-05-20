//! `/projects/:project_id/role-bindings` and grant/revoke endpoints for
//! project-scoped role bindings (both user-direct and via teams).

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{Project, ProjectRoleBinding, Role, Team, TeamRoleBinding, User};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/projects/:project_id/role-bindings",
            get(list_bindings),
        )
        .route(
            "/projects/:project_id/users/:user_id/roles",
            axum::routing::post(grant_user_role),
        )
        .route(
            "/projects/:project_id/users/:user_id/roles/:role_id",
            axum::routing::delete(revoke_user_role),
        )
        .route(
            "/projects/:project_id/teams/:team_id/roles",
            axum::routing::post(grant_team_role),
        )
        .route(
            "/projects/:project_id/teams/:team_id/roles/:role_id",
            axum::routing::delete(revoke_team_role),
        )
}

async fn resolve_project(state: &AppState, key_or_id: &str) -> Result<Project, ApiError> {
    Project::resolve(state.db(), key_or_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())
}

fn require_grant(user: &AuthUser) -> Result<(), ApiError> {
    if user.require_admin().is_ok() {
        return Ok(());
    }
    user.require_permission("role:update")
}

async fn list_bindings(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(project_id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    actor.require_permission("role:read")?;
    let project = resolve_project(&state, &project_id).await?;

    let user_bindings = ProjectRoleBinding::list_for_project(state.db(), &project.id)
        .await
        .map_err(ApiError::from)?;
    let team_bindings = TeamRoleBinding::list_for_project(state.db(), &project.id)
        .await
        .map_err(ApiError::from)?;

    let users: Vec<serde_json::Value> = user_bindings
        .iter()
        .map(|b| {
            json!({
                "user_id": b.user_id,
                "role_id": b.role_id,
            })
        })
        .collect();
    let teams: Vec<serde_json::Value> = team_bindings
        .iter()
        .map(|b| {
            json!({
                "team_id": b.team_id,
                "role_id": b.role_id,
            })
        })
        .collect();
    Ok(Json(json!({
        "project_id": project.id,
        "users": users,
        "teams": teams,
    })))
}

#[derive(Debug, Deserialize)]
pub struct GrantRoleBody {
    #[serde(alias = "roleId")]
    pub role_id: String,
}

async fn grant_user_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path((project_id, user_id)): Path<(String, String)>,
    Json(body): Json<GrantRoleBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    require_grant(&actor)?;
    let project = resolve_project(&state, &project_id).await?;
    let _u = User::get(state.db(), &user_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let role = Role::get(state.db(), &body.role_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    ProjectRoleBinding::assign(state.db(), &user_id, &project.id, &role.id)
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&actor.id),
        "project_role.granted",
        "project",
        Some(&project.id),
        Some(&project.id),
        None,
        json!({ "user_id": user_id, "role_key": role.key, "role_id": role.id }),
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "project_id": project.id,
            "user_id": user_id,
            "role_id": role.id,
        })),
    ))
}

async fn revoke_user_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path((project_id, user_id, role_id)): Path<(String, String, String)>,
) -> Result<StatusCode, ApiError> {
    require_grant(&actor)?;
    let project = resolve_project(&state, &project_id).await?;
    let removed = ProjectRoleBinding::unassign(state.db(), &user_id, &project.id, &role_id)
        .await
        .map_err(ApiError::from)?;
    if !removed {
        return Err(ApiError::not_found());
    }
    audit::log(
        &state,
        Some(&actor.id),
        "project_role.revoked",
        "project",
        Some(&project.id),
        Some(&project.id),
        None,
        json!({ "user_id": user_id, "role_id": role_id }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn grant_team_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path((project_id, team_id)): Path<(String, String)>,
    Json(body): Json<GrantRoleBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    require_grant(&actor)?;
    let project = resolve_project(&state, &project_id).await?;
    let _team = Team::get(state.db(), &team_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let role = Role::get(state.db(), &body.role_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    TeamRoleBinding::assign_team_role(state.db(), &team_id, &project.id, &role.id)
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&actor.id),
        "project_role.team_granted",
        "project",
        Some(&project.id),
        Some(&project.id),
        None,
        json!({ "team_id": team_id, "role_key": role.key, "role_id": role.id }),
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "project_id": project.id,
            "team_id": team_id,
            "role_id": role.id,
        })),
    ))
}

async fn revoke_team_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path((project_id, team_id, role_id)): Path<(String, String, String)>,
) -> Result<StatusCode, ApiError> {
    require_grant(&actor)?;
    let project = resolve_project(&state, &project_id).await?;
    let removed = TeamRoleBinding::unassign_team_role(state.db(), &team_id, &project.id, &role_id)
        .await
        .map_err(ApiError::from)?;
    if !removed {
        return Err(ApiError::not_found());
    }
    audit::log(
        &state,
        Some(&actor.id),
        "project_role.team_revoked",
        "project",
        Some(&project.id),
        Some(&project.id),
        None,
        json!({ "team_id": team_id, "role_id": role_id }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}
