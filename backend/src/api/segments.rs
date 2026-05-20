use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, patch};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;

use crate::api::projects::is_valid_slug;
use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{new_id, now_iso, Project, Segment};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/projects/:id/segments",
            get(list).post(create),
        )
        .route(
            "/segments/:id",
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
    let items = Segment::list_for_project(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?;
    Ok(Json(json!({ "items": items })))
}

#[derive(Debug, Deserialize)]
pub struct CreateSegmentBody {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub conditions: serde_json::Value,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
    Json(body): Json<CreateSegmentBody>,
) -> Result<(StatusCode, Json<Segment>), ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;

    if !is_valid_slug(&body.key) {
        return Err(ApiError::validation("segment_key_invalid"));
    }
    validate_conditions(&body.conditions)?;

    if Segment::get_by_key(state.db(), &project_id, &body.key)
        .await
        .map_err(ApiError::from)?
        .is_some()
    {
        return Err(ApiError::conflict("conflict"));
    }

    let id = new_id();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO segments (id, project_id, key, name, description, conditions, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&body.key)
    .bind(&body.name)
    .bind(&body.description)
    .bind(serde_json::to_string(&body.conditions).unwrap_or("[]".to_string()))
    .bind(&now)
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let seg = Segment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "segment.created",
        "segment",
        Some(&seg.id),
        Some(&project_id),
        None,
        json!({ "after": seg }),
    )
    .await;

    Ok((StatusCode::CREATED, Json(seg)))
}

#[derive(Debug, Deserialize)]
pub struct UpdateSegmentBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub conditions: Option<serde_json::Value>,
}

async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateSegmentBody>,
) -> Result<Json<Segment>, ApiError> {
    let before = Segment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    if let Some(c) = &body.conditions {
        validate_conditions(c)?;
    }

    let name = body.name.unwrap_or_else(|| before.name.clone());
    let desc = body.description.or(before.description.clone());
    let conds = body
        .conditions
        .map(|c| serde_json::to_string(&c).unwrap_or("[]".to_string()))
        .unwrap_or_else(|| serde_json::to_string(&before.conditions).unwrap_or("[]".to_string()));

    sqlx::query(
        "UPDATE segments SET name = ?, description = ?, conditions = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&name)
    .bind(&desc)
    .bind(&conds)
    .bind(now_iso())
    .bind(&id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let after = Segment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "segment.updated",
        "segment",
        Some(&id),
        Some(&before.project_id),
        None,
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
    let before = Segment::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    // segment_in_use: any flag rule **in this project** references this
    // segment, either via the explicit `inSegment` / `notInSegment` operator
    // or via the older `attribute:"segment"` shape. Scoping to the segment's
    // project_id is essential — segment keys are only unique within a project,
    // so a global match would 409 on unrelated keys in other projects.
    let row = sqlx::query(
        "SELECT f.id, f.key FROM flags f \
         JOIN flag_states fs ON fs.flag_id = f.id \
         WHERE f.project_id = ? \
           AND (fs.rules LIKE '%\"inSegment\"%' \
                OR fs.rules LIKE '%\"notInSegment\"%' \
                OR fs.rules LIKE '%\"attribute\":\"segment\"%') \
           AND fs.rules LIKE ? \
         GROUP BY f.id, f.key",
    )
    .bind(&before.project_id)
    .bind(format!("%\"{}\"%", before.key))
    .fetch_all(&**state.db())
    .await
    .map_err(ApiError::from)?;
    if !row.is_empty() {
        let flags: Vec<serde_json::Value> = row
            .iter()
            .map(|r| {
                json!({
                    "id": r.try_get::<String, _>("id").unwrap_or_default(),
                    "key": r.try_get::<String, _>("key").unwrap_or_default(),
                })
            })
            .collect();
        return Err(ApiError::conflict_with_details(
            "segment_in_use",
            json!({ "flags": flags }),
        ));
    }

    sqlx::query("DELETE FROM segments WHERE id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "segment.deleted",
        "segment",
        Some(&id),
        Some(&before.project_id),
        None,
        json!({ "before": before }),
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

fn validate_conditions(v: &serde_json::Value) -> Result<(), ApiError> {
    let arr = v
        .as_array()
        .ok_or_else(|| ApiError::validation("conditions_not_array"))?;
    for (i, c) in arr.iter().enumerate() {
        let obj = c
            .as_object()
            .ok_or_else(|| ApiError::validation_with_details(
                "validation_failed",
                json!({ "index": i, "reason": "not_object" }),
            ))?;
        let attr = obj
            .get("attribute")
            .and_then(|s| s.as_str())
            .unwrap_or_default();
        if attr.is_empty() {
            return Err(ApiError::validation_with_details(
                "validation_failed",
                json!({ "index": i, "reason": "missing_attribute" }),
            ));
        }
        let op = obj.get("op").and_then(|s| s.as_str()).unwrap_or_default();
        if !is_known_op(op) {
            return Err(ApiError::validation_with_details(
                "validation_failed",
                json!({ "index": i, "reason": format!("unknown_op:{op}") }),
            ));
        }
    }
    Ok(())
}

pub fn is_known_op(op: &str) -> bool {
    matches!(
        op,
        "in" | "notIn"
            | "equals"
            | "notEquals"
            | "contains"
            | "notContains"
            | "startsWith"
            | "endsWith"
            | "matches"
            | "gt"
            | "gte"
            | "lt"
            | "lte"
            | "before"
            | "after"
            | "semverGt"
            | "semverLt"
            | "semverEq"
            | "inSegment"
            | "notInSegment"
    )
}
