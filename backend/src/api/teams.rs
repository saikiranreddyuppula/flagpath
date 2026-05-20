//! `/teams/*` — team CRUD, membership, and project-scoped role bindings.

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{Role, Team, TeamRoleBinding, TeamUser, User};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/teams", get(list).post(create))
        .route(
            "/teams/:id",
            get(get_one).patch(update).delete(delete),
        )
        .route(
            "/teams/:id/members",
            get(list_members).post(add_member),
        )
        .route(
            "/teams/:id/members/:user_id",
            axum::routing::delete(remove_member),
        )
        .route(
            "/teams/:id/roles",
            get(list_roles).post(assign_role),
        )
        .route(
            "/teams/:id/roles/:project_id/:role_id",
            axum::routing::delete(unassign_role),
        )
}

fn team_view(t: &Team) -> serde_json::Value {
    json!({
        "id": t.id,
        "name": t.name,
        "description": t.description,
        "created_at": t.created_at,
    })
}

async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_permission("user:read")?;
    let teams = Team::list(state.db()).await.map_err(ApiError::from)?;
    let items: Vec<serde_json::Value> = teams.iter().map(team_view).collect();
    Ok(Json(json!({ "items": items })))
}

async fn get_one(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_permission("user:read")?;
    let team = Team::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(team_view(&team)))
}

#[derive(Debug, Deserialize)]
pub struct CreateTeamBody {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
}

fn require_team_admin(user: &AuthUser) -> Result<(), ApiError> {
    if user.require_admin().is_ok() {
        return Ok(());
    }
    user.require_permission("user:update")
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateTeamBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    require_team_admin(&user)?;
    if body.name.trim().is_empty() {
        return Err(ApiError::validation("team_name_required"));
    }
    if Team::get_by_name(state.db(), &body.name)
        .await
        .map_err(ApiError::from)?
        .is_some()
    {
        return Err(ApiError::conflict("team_name_taken"));
    }
    let team = Team::create_team(state.db(), &body.name, body.description.as_deref())
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "team.created",
        "team",
        Some(&team.id),
        None,
        None,
        json!({ "name": team.name }),
    )
    .await;
    Ok((StatusCode::CREATED, Json(team_view(&team))))
}

#[derive(Debug, Deserialize)]
pub struct UpdateTeamBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<Option<String>>,
}

async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateTeamBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_team_admin(&user)?;
    let desc_arg = body.description.as_ref().map(|d| d.as_deref());
    let updated = Team::update(state.db(), &id, body.name.as_deref(), desc_arg)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    audit::log(
        &state,
        Some(&user.id),
        "team.updated",
        "team",
        Some(&updated.id),
        None,
        None,
        json!({ "name": updated.name }),
    )
    .await;
    Ok(Json(team_view(&updated)))
}

async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    require_team_admin(&user)?;
    let existing = Team::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Team::delete(state.db(), &id).await.map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "team.deleted",
        "team",
        Some(&id),
        None,
        None,
        json!({ "name": existing.name }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_members(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_permission("user:read")?;
    let _team = Team::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let user_ids = TeamUser::members(state.db(), &id)
        .await
        .map_err(ApiError::from)?;
    let mut items: Vec<serde_json::Value> = Vec::with_capacity(user_ids.len());
    for uid in user_ids {
        if let Some(u) = User::get(state.db(), &uid).await.map_err(ApiError::from)? {
            items.push(json!({
                "user_id": u.id,
                "email": u.email,
                "name": u.name,
                "is_active": u.is_active,
            }));
        }
    }
    Ok(Json(json!({ "items": items })))
}

#[derive(Debug, Deserialize)]
pub struct AddMemberBody {
    pub user_id: String,
}

async fn add_member(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<AddMemberBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    require_team_admin(&actor)?;
    let _team = Team::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let _u = User::get(state.db(), &body.user_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    TeamUser::add_user_to_team(state.db(), &id, &body.user_id)
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&actor.id),
        "team.member_added",
        "team",
        Some(&id),
        None,
        None,
        json!({ "user_id": body.user_id }),
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "team_id": id, "user_id": body.user_id })),
    ))
}

async fn remove_member(
    State(state): State<AppState>,
    actor: AuthUser,
    Path((id, user_id)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    require_team_admin(&actor)?;
    let removed = TeamUser::remove_user_from_team(state.db(), &id, &user_id)
        .await
        .map_err(ApiError::from)?;
    if !removed {
        return Err(ApiError::not_found());
    }
    audit::log(
        &state,
        Some(&actor.id),
        "team.member_removed",
        "team",
        Some(&id),
        None,
        None,
        json!({ "user_id": user_id }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_roles(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_permission("user:read")?;
    let _team = Team::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let bindings = TeamRoleBinding::list_for_team(state.db(), &id)
        .await
        .map_err(ApiError::from)?;
    let items: Vec<serde_json::Value> = bindings
        .iter()
        .map(|b| {
            json!({
                "team_id": b.team_id,
                "project_id": b.project_id,
                "role_id": b.role_id,
            })
        })
        .collect();
    Ok(Json(json!({ "items": items })))
}

#[derive(Debug, Deserialize)]
pub struct AssignTeamRoleBody {
    pub project_id: String,
    pub role_id: String,
}

async fn assign_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<AssignTeamRoleBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    require_team_admin(&actor)?;
    let _team = Team::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let role = Role::get(state.db(), &body.role_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    TeamRoleBinding::assign_team_role(state.db(), &id, &body.project_id, &role.id)
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&actor.id),
        "team.role_assigned",
        "team",
        Some(&id),
        Some(&body.project_id),
        None,
        json!({ "role_key": role.key, "role_id": role.id }),
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "team_id": id,
            "project_id": body.project_id,
            "role_id": role.id,
        })),
    ))
}

async fn unassign_role(
    State(state): State<AppState>,
    actor: AuthUser,
    Path((id, project_id, role_id)): Path<(String, String, String)>,
) -> Result<StatusCode, ApiError> {
    require_team_admin(&actor)?;
    let removed = TeamRoleBinding::unassign_team_role(state.db(), &id, &project_id, &role_id)
        .await
        .map_err(ApiError::from)?;
    if !removed {
        return Err(ApiError::not_found());
    }
    audit::log(
        &state,
        Some(&actor.id),
        "team.role_unassigned",
        "team",
        Some(&id),
        Some(&project_id),
        None,
        json!({ "role_id": role_id }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}
