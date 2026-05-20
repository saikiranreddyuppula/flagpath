use std::collections::HashSet;

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;

use crate::api::projects::is_valid_slug;
use crate::api::segments::is_known_op;
use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{
    new_id, now_iso, Environment, Flag, FlagState, PendingChange, Project,
};
use crate::state::AppState;
use crate::webhooks_emit::{self, events};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/projects/:id/flags", get(list).post(create))
        .route(
            "/flags/:id",
            get(read).patch(update).delete(delete),
        )
        .route("/flags/:id/toggle", post(toggle))
        .route("/flags/:id/targeting", patch(targeting))
        .route("/flags/:id/history", get(history))
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    pub cursor: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
    #[serde(default)]
    pub archived: Option<bool>,
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub tag: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub env: Option<String>,
}

async fn list(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(project_id): Path<String>,
    Query(q): Query<ListQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;

    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let archived = q.archived.unwrap_or(false);
    let search_term = q.search.or(q.q);

    let mut sql = String::from(
        "SELECT id, project_id, key, name, description, kind, variants, default_variant, \
                tags, prerequisites, archived, client_visible, created_at, updated_at, \
                stale_since, last_evaluated_at \
         FROM flags WHERE project_id = ?",
    );
    sql.push_str(if archived {
        " AND archived = 1"
    } else {
        " AND archived = 0"
    });
    if search_term.as_deref().is_some_and(|s| !s.is_empty()) {
        sql.push_str(" AND (name LIKE ? OR key LIKE ?)");
    }
    if q.kind.is_some() {
        sql.push_str(" AND kind = ?");
    }
    sql.push_str(" ORDER BY created_at DESC LIMIT ?");

    let mut query = sqlx::query(&sql).bind(&project_id);
    if let Some(s) = &search_term {
        if !s.is_empty() {
            let like = format!("%{s}%");
            query = query.bind(like.clone()).bind(like);
        }
    }
    if let Some(k) = &q.kind {
        query = query.bind(k);
    }
    query = query.bind(limit);

    let rows = query.fetch_all(&**state.db()).await.map_err(ApiError::from)?;
    let mut items = Vec::with_capacity(rows.len());
    for r in rows {
        let f = Flag::from_row(&r).map_err(ApiError::from)?;
        if let Some(tag) = &q.tag {
            if !f.tags.iter().any(|t| t == tag) {
                continue;
            }
        }
        let states = build_state_summary(&state, &f.id, &project_id).await?;
        items.push(serde_json::json!({
            "id": f.id,
            "project_id": f.project_id,
            "key": f.key,
            "name": f.name,
            "description": f.description,
            "kind": f.kind,
            "variants": f.variants,
            "default_variant": f.default_variant,
            "tags": f.tags,
            "prerequisites": f.prerequisites,
            "client_visible": f.client_visible,
            "archived": f.archived,
            "created_at": f.created_at,
            "updated_at": f.updated_at,
            "states": states,
        }));
    }
    Ok(Json(json!({ "items": items, "next_cursor": serde_json::Value::Null })))
}

#[derive(Debug, Deserialize)]
pub struct CreateFlagBody {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub kind: String,
    pub variants: serde_json::Value,
    pub default_variant: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub client_visible: Option<bool>,
    #[serde(default)]
    pub prerequisites: Vec<serde_json::Value>,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
    Json(body): Json<CreateFlagBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;

    if !is_valid_slug(&body.key) {
        return Err(ApiError::validation("flag_key_invalid"));
    }
    let variants_obj = body
        .variants
        .as_object()
        .ok_or_else(|| ApiError::validation("variants_not_object"))?;
    if variants_obj.len() < 2 {
        return Err(ApiError::with_status(StatusCode::UNPROCESSABLE_ENTITY, "min_variants"));
    }
    if !variants_obj.contains_key(&body.default_variant) {
        return Err(ApiError::validation("default_variant_unknown"));
    }
    if !matches!(body.kind.as_str(), "bool" | "string" | "number" | "json") {
        return Err(ApiError::validation("kind_invalid"));
    }

    if Flag::get_by_key(state.db(), &project_id, &body.key)
        .await
        .map_err(ApiError::from)?
        .is_some()
    {
        return Err(ApiError::conflict("flag_key_taken"));
    }

    // Validate prerequisites for cycles (we only need to check that the
    // referenced prereq flag would not eventually depend on us — but at
    // create time we have no inbound deps, so cycles are impossible. Defer
    // the check to PATCH).

    let id = new_id();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO flags (id, project_id, key, name, description, kind, variants, default_variant, \
            tags, prerequisites, archived, client_visible, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&body.key)
    .bind(&body.name)
    .bind(&body.description)
    .bind(&body.kind)
    .bind(serde_json::to_string(&body.variants).unwrap())
    .bind(&body.default_variant)
    .bind(serde_json::to_string(&body.tags).unwrap())
    .bind(serde_json::to_string(&body.prerequisites).unwrap())
    .bind(if body.client_visible.unwrap_or(true) { 1_i64 } else { 0_i64 })
    .bind(&now)
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    // Create FlagState rows for every existing env in the project (S-FLAG-1).
    let envs = Environment::list_for_project(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?;
    for env in &envs {
        sqlx::query(
            "INSERT INTO flag_states (flag_id, environment_id, enabled, default_variant_override, rules, updated_at) \
             VALUES (?, ?, 0, NULL, '[]', ?)",
        )
        .bind(&id)
        .bind(&env.id)
        .bind(&now)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    }

    let flag = Flag::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "flag.created",
        "flag",
        Some(&flag.id),
        Some(&project_id),
        None,
        json!({ "after": flag }),
    )
    .await;
    webhooks_emit::emit(
        &state,
        events::FLAG_CREATED,
        Some(&project_id),
        json!({ "flag": flag }),
    );

    let response = build_flag_detail(&state, &flag).await?;
    Ok((StatusCode::CREATED, Json(response)))
}

async fn read(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let flag = Flag::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(build_flag_detail(&state, &flag).await?))
}

#[derive(Debug, Deserialize)]
pub struct UpdateFlagBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub variants: Option<serde_json::Value>,
    #[serde(default)]
    pub default_variant: Option<String>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub archived: Option<bool>,
    #[serde(default)]
    pub client_visible: Option<bool>,
    #[serde(default)]
    pub prerequisites: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    pub change_reason: Option<String>,
}

async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateFlagBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let before = Flag::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let new_variants = match &body.variants {
        Some(v) => v
            .as_object()
            .cloned()
            .ok_or_else(|| ApiError::validation("variants_not_object"))?,
        None => before.variants.clone(),
    };
    let new_default_variant = body.default_variant.clone().unwrap_or_else(|| before.default_variant.clone());
    if !new_variants.contains_key(&new_default_variant) {
        return Err(ApiError::validation("default_variant_unknown"));
    }
    if new_variants.len() < 2 {
        return Err(ApiError::with_status(StatusCode::UNPROCESSABLE_ENTITY, "min_variants"));
    }

    // If variants changed: enforce variant_in_use protection.
    if body.variants.is_some() {
        let removed: Vec<&String> = before
            .variants
            .keys()
            .filter(|k| !new_variants.contains_key(*k))
            .collect();
        if !removed.is_empty() {
            let usage = collect_variant_usage(&state, &id, &removed).await?;
            if !usage.is_empty() {
                return Err(ApiError::conflict_with_details(
                    "variant_in_use",
                    json!({ "removed": removed, "usages": usage }),
                ));
            }
        }
    }

    // Prerequisite cycle check.
    if let Some(prereqs) = &body.prerequisites {
        check_prereq_cycle(&state, &before, prereqs).await?;
    }

    let new_name = body.name.clone().unwrap_or_else(|| before.name.clone());
    let new_desc = body.description.clone().or(before.description.clone());
    let new_tags = body.tags.clone().unwrap_or_else(|| before.tags.clone());
    let new_archived = body.archived.unwrap_or(before.archived);
    let new_client_visible = body.client_visible.unwrap_or(before.client_visible);
    let new_prereqs = body
        .prerequisites
        .clone()
        .unwrap_or_else(|| before.prerequisites.clone());

    sqlx::query(
        "UPDATE flags SET name = ?, description = ?, variants = ?, default_variant = ?, \
            tags = ?, archived = ?, client_visible = ?, prerequisites = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&new_name)
    .bind(&new_desc)
    .bind(serde_json::to_string(&new_variants).unwrap())
    .bind(&new_default_variant)
    .bind(serde_json::to_string(&new_tags).unwrap())
    .bind(if new_archived { 1_i64 } else { 0_i64 })
    .bind(if new_client_visible { 1_i64 } else { 0_i64 })
    .bind(serde_json::to_string(&new_prereqs).unwrap())
    .bind(now_iso())
    .bind(&id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let after = Flag::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    audit::log(
        &state,
        Some(&user.id),
        "flag.updated",
        "flag",
        Some(&after.id),
        Some(&before.project_id),
        None,
        json!({
            "before": before,
            "after": after,
            "change_reason": body.change_reason,
        }),
    )
    .await;

    Ok(Json(build_flag_detail(&state, &after).await?))
}

async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let before = Flag::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    // Soft-archive per CONTEXT.md.
    sqlx::query("UPDATE flags SET archived = 1, updated_at = ? WHERE id = ?")
        .bind(now_iso())
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "flag.deleted",
        "flag",
        Some(&id),
        Some(&before.project_id),
        None,
        json!({ "before": before }),
    )
    .await;
    webhooks_emit::emit(
        &state,
        events::FLAG_DELETED,
        Some(&before.project_id),
        json!({ "flag_id": id, "flag_key": before.key }),
    );
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct ToggleBody {
    pub environment_id: String,
    pub enabled: bool,
    #[serde(default)]
    pub change_reason: Option<String>,
}

async fn toggle(
    State(state): State<AppState>,
    user: AuthUser,
    Path(flag_id): Path<String>,
    Json(body): Json<ToggleBody>,
) -> Result<axum::response::Response, ApiError> {
    use axum::response::IntoResponse;

    let flag = Flag::get(state.db(), &flag_id)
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

    if env.require_approval {
        let pending = enqueue_pending(
            &state,
            &user.id,
            &flag_id,
            &env.id,
            "flag.toggle",
            json!({ "enabled": body.enabled, "change_reason": body.change_reason }),
            json!(FlagState::get(state.db(), &flag_id, &env.id)
                .await
                .map_err(ApiError::from)?),
        )
        .await?;
        return Ok((
            StatusCode::ACCEPTED,
            Json(json!({ "pending_change_id": pending.id, "status": "pending" })),
        )
            .into_response());
    }

    let before = FlagState::get(state.db(), &flag_id, &env.id)
        .await
        .map_err(ApiError::from)?;

    sqlx::query(
        "UPDATE flag_states SET enabled = ?, updated_at = ? WHERE flag_id = ? AND environment_id = ?",
    )
    .bind(if body.enabled { 1_i64 } else { 0_i64 })
    .bind(now_iso())
    .bind(&flag_id)
    .bind(&env.id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let after = FlagState::get(state.db(), &flag_id, &env.id)
        .await
        .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "flag.toggle",
        "flag",
        Some(&flag.id),
        Some(&flag.project_id),
        Some(&env.id),
        json!({ "before": before, "after": after, "change_reason": body.change_reason }),
    )
    .await;
    webhooks_emit::emit(
        &state,
        events::FLAG_TOGGLED,
        Some(&flag.project_id),
        json!({
            "flag_id": flag.id, "flag_key": flag.key,
            "environment_id": env.id, "environment_key": env.key,
            "enabled": body.enabled,
        }),
    );
    state.bump_etag(&env.id);
    state.notifier.notify_env(&env.id);
    Ok(Json(json!({ "state": after })).into_response())
}

#[derive(Debug, Deserialize)]
pub struct TargetingBody {
    pub environment_id: String,
    pub rules: serde_json::Value,
    #[serde(default)]
    pub default_variant_override: Option<String>,
    #[serde(default)]
    pub change_reason: Option<String>,
}

async fn targeting(
    State(state): State<AppState>,
    user: AuthUser,
    Path(flag_id): Path<String>,
    Json(body): Json<TargetingBody>,
) -> Result<axum::response::Response, ApiError> {
    use axum::response::IntoResponse;

    let flag = Flag::get(state.db(), &flag_id)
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

    validate_rules(&body.rules, &flag.variants)?;
    if let Some(ov) = &body.default_variant_override {
        if !flag.variants.contains_key(ov) {
            return Err(ApiError::conflict("conflict"));
        }
    }

    if env.require_approval {
        let before = FlagState::get(state.db(), &flag_id, &env.id)
            .await
            .map_err(ApiError::from)?;
        let pending = enqueue_pending(
            &state,
            &user.id,
            &flag_id,
            &env.id,
            "flag.targeting",
            json!({
                "rules": body.rules,
                "default_variant_override": body.default_variant_override,
                "change_reason": body.change_reason,
            }),
            json!(before),
        )
        .await?;
        return Ok((
            StatusCode::ACCEPTED,
            Json(json!({ "pending_change_id": pending.id, "status": "pending" })),
        )
            .into_response());
    }

    let before = FlagState::get(state.db(), &flag_id, &env.id)
        .await
        .map_err(ApiError::from)?;

    sqlx::query(
        "UPDATE flag_states SET rules = ?, default_variant_override = ?, updated_at = ? \
         WHERE flag_id = ? AND environment_id = ?",
    )
    .bind(serde_json::to_string(&body.rules).unwrap())
    .bind(&body.default_variant_override)
    .bind(now_iso())
    .bind(&flag_id)
    .bind(&env.id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let after = FlagState::get(state.db(), &flag_id, &env.id)
        .await
        .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "flag.targeting",
        "flag",
        Some(&flag.id),
        Some(&flag.project_id),
        Some(&env.id),
        json!({ "before": before, "after": after, "change_reason": body.change_reason }),
    )
    .await;
    webhooks_emit::emit(
        &state,
        events::FLAG_TARGETING_UPDATED,
        Some(&flag.project_id),
        json!({
            "flag_id": flag.id, "flag_key": flag.key,
            "environment_id": env.id, "environment_key": env.key,
        }),
    );
    state.bump_etag(&env.id);
    state.notifier.notify_env(&env.id);
    Ok(Json(json!({ "state": after })).into_response())
}

async fn history(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(id): Path<String>,
    Query(q): Query<ListQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let rows = sqlx::query(
        "SELECT id, actor_user_id, action, resource_type, resource_id, project_id, environment_id, payload, created_at \
         FROM audit_log WHERE resource_type = 'flag' AND resource_id = ? \
         ORDER BY created_at DESC LIMIT ?",
    )
    .bind(&id)
    .bind(limit)
    .fetch_all(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let items: Vec<serde_json::Value> = rows
        .iter()
        .map(audit_row_to_json)
        .collect();
    Ok(Json(json!({ "items": items, "next_cursor": serde_json::Value::Null })))
}

// === helpers =====================================================

async fn build_flag_detail(
    state: &AppState,
    flag: &Flag,
) -> Result<serde_json::Value, ApiError> {
    let envs = Environment::list_for_project(state.db(), &flag.project_id)
        .await
        .map_err(ApiError::from)?;
    let mut states = serde_json::Map::new();
    for env in envs {
        let st = FlagState::get(state.db(), &flag.id, &env.id)
            .await
            .map_err(ApiError::from)?;
        states.insert(
            env.key.clone(),
            json!({
                "enabled": st.enabled,
                "default_variant_override": st.default_variant_override,
                "rules": st.rules,
                "updated_at": st.updated_at,
            }),
        );
    }
    Ok(json!({
        "id": flag.id,
        "project_id": flag.project_id,
        "key": flag.key,
        "name": flag.name,
        "description": flag.description,
        "kind": flag.kind,
        "variants": flag.variants,
        "default_variant": flag.default_variant,
        "tags": flag.tags,
        "prerequisites": flag.prerequisites,
        "client_visible": flag.client_visible,
        "archived": flag.archived,
        "created_at": flag.created_at,
        "updated_at": flag.updated_at,
        "states": states,
    }))
}

async fn build_state_summary(
    state: &AppState,
    flag_id: &str,
    project_id: &str,
) -> Result<serde_json::Value, ApiError> {
    let envs = Environment::list_for_project(state.db(), project_id)
        .await
        .map_err(ApiError::from)?;
    let mut out = serde_json::Map::new();
    for env in envs {
        let st = FlagState::get(state.db(), flag_id, &env.id)
            .await
            .map_err(ApiError::from)?;
        out.insert(
            env.key.clone(),
            json!({
                "enabled": st.enabled,
                "default_variant_override": st.default_variant_override,
                "updated_at": st.updated_at,
            }),
        );
    }
    Ok(serde_json::Value::Object(out))
}

fn validate_rules(
    rules: &serde_json::Value,
    variants: &serde_json::Map<String, serde_json::Value>,
) -> Result<(), ApiError> {
    let arr = rules
        .as_array()
        .ok_or_else(|| ApiError::with_status_code("invalid_rules", StatusCode::UNPROCESSABLE_ENTITY))?;
    let mut details: Vec<serde_json::Value> = Vec::new();
    for (i, r) in arr.iter().enumerate() {
        let obj = match r.as_object() {
            Some(o) => o,
            None => {
                details.push(json!({ "index": i, "reason": "not_object" }));
                continue;
            }
        };
        if obj.get("id").and_then(|v| v.as_str()).is_none() {
            details.push(json!({ "index": i, "reason": "missing_id" }));
        }
        if let Some(conds) = obj.get("conditions") {
            if let Some(cond_arr) = conds.as_array() {
                for (ci, c) in cond_arr.iter().enumerate() {
                    let co = match c.as_object() {
                        Some(o) => o,
                        None => {
                            details.push(json!({ "index": i, "reason": format!("condition[{ci}]_not_object") }));
                            continue;
                        }
                    };
                    let attr = co.get("attribute").and_then(|s| s.as_str()).unwrap_or("");
                    let op = co.get("op").and_then(|s| s.as_str()).unwrap_or("");
                    let values = co.get("values").and_then(|v| v.as_array());
                    if attr.is_empty() {
                        details.push(json!({ "index": i, "reason": format!("condition[{ci}]_attribute_required") }));
                    }
                    if !is_known_op(op) {
                        details.push(json!({ "index": i, "reason": format!("condition[{ci}]_unknown_op:{op}") }));
                    }
                    if values.map(|a| a.is_empty()).unwrap_or(true) {
                        details.push(json!({ "index": i, "reason": format!("condition[{ci}]_values_required") }));
                    }
                }
            } else {
                details.push(json!({ "index": i, "reason": "conditions_not_array" }));
            }
        }
        let rollout = match obj.get("rollout").and_then(|v| v.as_object()) {
            Some(o) => o,
            None => {
                details.push(json!({ "index": i, "reason": "missing_rollout" }));
                continue;
            }
        };
        if let Some(v) = rollout.get("variant").and_then(|v| v.as_str()) {
            if !variants.contains_key(v) {
                details.push(json!({ "index": i, "reason": format!("rollout_variant_unknown:{v}") }));
            }
        } else if let Some(weights) = rollout.get("weights").and_then(|v| v.as_object()) {
            let mut sum: u64 = 0;
            for (k, v) in weights {
                if !variants.contains_key(k) {
                    details.push(json!({ "index": i, "reason": format!("weight_variant_unknown:{k}") }));
                }
                sum += v.as_u64().unwrap_or(0);
            }
            if sum != 100 {
                details.push(json!({ "index": i, "reason": format!("weights_sum_{sum}_not_100") }));
            }
        } else {
            details.push(json!({ "index": i, "reason": "rollout_requires_variant_or_weights" }));
        }
    }
    if !details.is_empty() {
        return Err(ApiError::validation_with_details_and_code(
            "invalid_rules",
            json!(details),
            StatusCode::UNPROCESSABLE_ENTITY,
        ));
    }
    Ok(())
}

async fn collect_variant_usage(
    state: &AppState,
    flag_id: &str,
    removed: &[&String],
) -> Result<Vec<serde_json::Value>, ApiError> {
    let mut usages: Vec<serde_json::Value> = vec![];
    let rows = sqlx::query(
        "SELECT environment_id, default_variant_override, rules FROM flag_states WHERE flag_id = ?",
    )
    .bind(flag_id)
    .fetch_all(&**state.db())
    .await
    .map_err(ApiError::from)?;
    for r in rows {
        let env_id: String = r.try_get("environment_id").unwrap_or_default();
        let dvo: Option<String> = r.try_get("default_variant_override").ok();
        let rules_str: String = r.try_get("rules").unwrap_or_else(|_| "[]".into());
        for v in removed {
            if dvo.as_deref() == Some(v.as_str()) {
                usages.push(json!({ "env_id": env_id, "variant": v, "reason": "default_override" }));
            }
            if rules_str.contains(&format!("\"{}\"", v)) {
                usages.push(json!({ "env_id": env_id, "variant": v, "reason": "rule" }));
            }
        }
    }
    Ok(usages)
}

async fn check_prereq_cycle(
    state: &AppState,
    flag: &Flag,
    new_prereqs: &[serde_json::Value],
) -> Result<(), ApiError> {
    let mut visited: HashSet<String> = HashSet::new();
    let mut stack: Vec<String> = new_prereqs
        .iter()
        .filter_map(|p| p.get("flag_key").and_then(|s| s.as_str()).map(String::from))
        .collect();
    while let Some(key) = stack.pop() {
        if key == flag.key {
            return Err(ApiError::conflict_with_details(
                "prerequisite_cycle",
                json!({ "path": [&flag.key, &key] }),
            ));
        }
        if !visited.insert(key.clone()) {
            continue;
        }
        if let Some(other) = Flag::get_by_key(state.db(), &flag.project_id, &key)
            .await
            .map_err(ApiError::from)?
        {
            for p in &other.prerequisites {
                if let Some(k) = p.get("flag_key").and_then(|s| s.as_str()) {
                    stack.push(k.to_string());
                }
            }
        }
    }
    Ok(())
}

async fn enqueue_pending(
    state: &AppState,
    requester_id: &str,
    flag_id: &str,
    env_id: &str,
    action: &str,
    payload: serde_json::Value,
    before: serde_json::Value,
) -> Result<PendingChange, ApiError> {
    let id = new_id();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO pending_changes (id, flag_id, environment_id, requested_by_user_id, action, payload, before_payload, status, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
    )
    .bind(&id)
    .bind(flag_id)
    .bind(env_id)
    .bind(requester_id)
    .bind(action)
    .bind(serde_json::to_string(&payload).unwrap())
    .bind(serde_json::to_string(&before).unwrap())
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        state,
        Some(requester_id),
        "pending_change.requested",
        "pending_change",
        Some(&id),
        None,
        Some(env_id),
        json!({ "action": action, "payload": payload }),
    )
    .await;
    webhooks_emit::emit(
        state,
        events::PENDING_CHANGE_REQUESTED,
        None,
        json!({ "pending_change_id": id, "action": action }),
    );

    Ok(PendingChange::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?)
}

fn audit_row_to_json(r: &sqlx::any::AnyRow) -> serde_json::Value {
    let payload_str: String = r.try_get("payload").unwrap_or_else(|_| "{}".into());
    let payload: serde_json::Value =
        serde_json::from_str(&payload_str).unwrap_or(serde_json::Value::Null);
    json!({
        "id": r.try_get::<String, _>("id").unwrap_or_default(),
        "actor_user_id": r.try_get::<Option<String>, _>("actor_user_id").unwrap_or(None),
        "action": r.try_get::<String, _>("action").unwrap_or_default(),
        "resource_type": r.try_get::<String, _>("resource_type").unwrap_or_default(),
        "resource_id": r.try_get::<Option<String>, _>("resource_id").unwrap_or(None),
        "project_id": r.try_get::<Option<String>, _>("project_id").unwrap_or(None),
        "environment_id": r.try_get::<Option<String>, _>("environment_id").unwrap_or(None),
        "payload": payload,
        "created_at": r.try_get::<String, _>("created_at").unwrap_or_default(),
    })
}
