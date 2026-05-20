use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::Row;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{new_id, now_iso, Project};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/projects", get(list).post(create))
        .route(
            "/projects/:id",
            get(read).patch(update).delete(delete),
        )
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    pub cursor: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
    #[serde(default)]
    pub search: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProjectListItem {
    #[serde(flatten)]
    pub project: Project,
    pub counts: ProjectCounts,
}

#[derive(Debug, Serialize, Default)]
pub struct ProjectCounts {
    pub flags: i64,
    pub environments: i64,
    pub segments: i64,
}

async fn list(
    State(state): State<AppState>,
    _user: AuthUser,
    Query(q): Query<ListQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let projects = match q.search {
        Some(s) if !s.is_empty() => {
            let like = format!("%{s}%");
            let rows = sqlx::query(
                "SELECT id, key, name, description, created_at FROM projects \
                 WHERE name LIKE ? OR key LIKE ? ORDER BY created_at ASC LIMIT ?",
            )
            .bind(&like)
            .bind(&like)
            .bind(limit)
            .fetch_all(&**state.db())
            .await
            .map_err(ApiError::from)?;
            rows.into_iter()
                .map(|r| Project::from_row(&r))
                .collect::<Result<Vec<_>, _>>()
                .map_err(ApiError::from)?
        }
        _ => Project::list(state.db(), limit)
            .await
            .map_err(ApiError::from)?,
    };

    let mut items = Vec::with_capacity(projects.len());
    for p in projects {
        let counts = project_counts(&state, &p.id).await?;
        items.push(ProjectListItem {
            project: p,
            counts,
        });
    }

    Ok(Json(json!({
        "items": items,
        "next_cursor": serde_json::Value::Null,
    })))
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectBody {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateProjectBody>,
) -> Result<(StatusCode, Json<ProjectListItem>), ApiError> {
    if !is_valid_slug(&body.key) {
        return Err(ApiError::validation("project_key_invalid"));
    }
    if body.name.trim().is_empty() {
        return Err(ApiError::validation("project_name_required"));
    }

    if Project::get_by_key(state.db(), &body.key)
        .await
        .map_err(ApiError::from)?
        .is_some()
    {
        return Err(ApiError::conflict("project_key_taken"));
    }

    let id = new_id();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO projects (id, key, name, description, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&body.key)
    .bind(&body.name)
    .bind(&body.description)
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    // Auto-create default environments per S-PRJ-1.
    seed_default_envs(&state, &id).await?;

    let project = Project::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "project.created",
        "project",
        Some(&project.id),
        Some(&project.id),
        None,
        json!({ "after": project }),
    )
    .await;

    let counts = project_counts(&state, &project.id).await?;
    Ok((
        StatusCode::CREATED,
        Json(ProjectListItem { project, counts }),
    ))
}

async fn read(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<ProjectListItem>, ApiError> {
    let project = Project::resolve(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let counts = project_counts(&state, &project.id).await?;
    Ok(Json(ProjectListItem { project, counts }))
}

#[derive(Debug, Deserialize)]
pub struct UpdateProjectBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateProjectBody>,
) -> Result<Json<ProjectListItem>, ApiError> {
    user.require_admin()?;

    let before = Project::resolve(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let id = before.id.clone();

    let new_name = body.name.unwrap_or_else(|| before.name.clone());
    let new_desc = body.description.or(before.description.clone());

    sqlx::query("UPDATE projects SET name = ?, description = ? WHERE id = ?")
        .bind(&new_name)
        .bind(&new_desc)
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;

    let after = Project::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "project.updated",
        "project",
        Some(&after.id),
        Some(&after.id),
        None,
        audit::diff_payload(json!(before), json!(after)),
    )
    .await;

    let counts = project_counts(&state, &after.id).await?;
    Ok(Json(ProjectListItem {
        project: after,
        counts,
    }))
}

async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    user.require_admin()?;

    let before = Project::resolve(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let id = before.id.clone();

    sqlx::query("DELETE FROM projects WHERE id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "project.deleted",
        "project",
        Some(&id),
        Some(&id),
        None,
        json!({ "before": before }),
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

pub fn is_valid_slug(s: &str) -> bool {
    if s.len() < 2 || s.len() > 40 {
        return false;
    }
    let bytes = s.as_bytes();
    if !bytes[0].is_ascii_lowercase() {
        return false;
    }
    bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

async fn project_counts(state: &AppState, project_id: &str) -> Result<ProjectCounts, ApiError> {
    let row = sqlx::query(
        "SELECT \
           (SELECT COUNT(*) FROM flags        WHERE project_id = ?) AS flags, \
           (SELECT COUNT(*) FROM environments WHERE project_id = ?) AS environments, \
           (SELECT COUNT(*) FROM segments     WHERE project_id = ?) AS segments",
    )
    .bind(project_id)
    .bind(project_id)
    .bind(project_id)
    .fetch_one(&**state.db())
    .await
    .map_err(ApiError::from)?;
    Ok(ProjectCounts {
        flags: row.try_get::<i64, _>("flags").unwrap_or(0),
        environments: row.try_get::<i64, _>("environments").unwrap_or(0),
        segments: row.try_get::<i64, _>("segments").unwrap_or(0),
    })
}

/// Default envs created on every new project (S-PRJ-1).
pub(crate) async fn seed_default_envs(state: &AppState, project_id: &str) -> Result<(), ApiError> {
    let envs = [
        ("dev", "Development", "#94a3b8", 0),
        ("staging", "Staging", "#f59e0b", 1),
        ("prod", "Production", "#ef4444", 2),
    ];
    for (key, name, color, order) in envs {
        sqlx::query(
            "INSERT INTO environments (id, project_id, key, name, color, require_approval, sort_order, created_at) \
             VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
        )
        .bind(new_id())
        .bind(project_id)
        .bind(key)
        .bind(name)
        .bind(color)
        .bind(order as i64)
        .bind(now_iso())
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    }
    Ok(())
}
