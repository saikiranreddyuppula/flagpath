//! Governance API: stale flags, dependency graph, and reverse-prerequisite
//! lookups. Routes are mounted under `/api/v1` by `server.rs`.

use axum::extract::{Path, Query, State};
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{Flag, Project};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/projects/:project_id/stale-flags",
            get(list_stale_flags),
        )
        .route(
            "/projects/:project_id/flag-dependency-graph",
            get(dependency_graph),
        )
        .route("/flags/:id/dependents", get(dependents))
}

#[derive(Debug, Deserialize)]
pub struct StaleFlagsQuery {
    #[serde(default)]
    pub env_id: Option<String>,
}

async fn list_stale_flags(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(project_id): Path<String>,
    Query(_q): Query<StaleFlagsQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let rows = sqlx::query(
        "SELECT id, project_id, key, name, description, kind, variants, default_variant, \
         tags, prerequisites, archived, client_visible, created_at, updated_at, \
         stale_since, last_evaluated_at \
         FROM flags WHERE project_id = ? AND stale_since IS NOT NULL AND archived = 0 \
         ORDER BY stale_since ASC",
    )
    .bind(&project.id)
    .fetch_all(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let mut items: Vec<serde_json::Value> = Vec::with_capacity(rows.len());
    for r in rows.iter() {
        let f = Flag::from_row(r).map_err(ApiError::from)?;
        items.push(json!({
            "id": f.id,
            "project_id": f.project_id,
            "key": f.key,
            "name": f.name,
            "kind": f.kind,
            "tags": f.tags,
            "archived": f.archived,
            "stale_since": f.stale_since,
            "last_evaluated_at": f.last_evaluated_at,
            "created_at": f.created_at,
            "updated_at": f.updated_at,
        }));
    }
    Ok(Json(json!({ "items": items })))
}

async fn dependency_graph(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(project_id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let flags = Flag::list_for_project(state.db(), &project.id)
        .await
        .map_err(ApiError::from)?;

    let mut nodes: Vec<serde_json::Value> = Vec::with_capacity(flags.len());
    let mut edges: Vec<serde_json::Value> = Vec::new();
    for f in &flags {
        nodes.push(json!({
            "id": f.id,
            "key": f.key,
            "name": f.name,
            "archived": f.archived,
            "stale": f.stale_since.is_some(),
        }));
        for p in &f.prerequisites {
            let to_key = p.get("flag_key").and_then(|v| v.as_str()).unwrap_or("");
            if to_key.is_empty() {
                continue;
            }
            let required_variant = p
                .get("variant")
                .or_else(|| p.get("required_variant"))
                .cloned()
                .unwrap_or(serde_json::Value::Null);
            edges.push(json!({
                "from_flag_key": f.key,
                "to_flag_key": to_key,
                "required_variant": required_variant,
            }));
        }
    }

    Ok(Json(json!({ "nodes": nodes, "edges": edges })))
}

async fn dependents(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let flag = Flag::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let flags = Flag::list_for_project(state.db(), &flag.project_id)
        .await
        .map_err(ApiError::from)?;

    let mut items: Vec<serde_json::Value> = Vec::new();
    for f in &flags {
        let depends_on_this = f.prerequisites.iter().any(|p| {
            p.get("flag_key")
                .and_then(|v| v.as_str())
                .map(|k| k == flag.key)
                .unwrap_or(false)
        });
        if depends_on_this {
            items.push(json!({
                "id": f.id,
                "key": f.key,
                "name": f.name,
                "archived": f.archived,
                "stale": f.stale_since.is_some(),
            }));
        }
    }

    Ok(Json(json!({ "items": items })))
}
