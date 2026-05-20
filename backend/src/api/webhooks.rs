use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use rand::RngCore;
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{new_id, now_iso, Project, Webhook};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/projects/:id/webhooks", get(list_for_project).post(create_for_project))
        .route("/webhooks/:id", patch(update).delete(delete))
        .route("/webhooks/:id/test", post(test_webhook))
        .route("/webhooks/:id/deliveries", get(deliveries))
}

async fn list_for_project(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_admin()?;
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;
    let items = Webhook::list_for_project(state.db(), Some(&project_id))
        .await
        .map_err(ApiError::from)?;
    let items_redacted: Vec<serde_json::Value> = items.iter().map(redact).collect();
    Ok(Json(json!({ "items": items_redacted })))
}

#[derive(Debug, Deserialize)]
pub struct CreateWebhookBody {
    pub url: String,
    pub events: Vec<String>,
    #[serde(default)]
    pub secret: Option<String>,
}

async fn create_for_project(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
    Json(body): Json<CreateWebhookBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    user.require_admin()?;
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;
    if body.url.trim().is_empty() {
        return Err(ApiError::validation("url_required"));
    }
    if body.events.is_empty() {
        return Err(ApiError::validation("events_required"));
    }

    let secret = body.secret.unwrap_or_else(|| {
        let mut buf = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut buf);
        hex::encode(buf)
    });

    let id = new_id();
    let now = now_iso();
    sqlx::query(
        "INSERT INTO webhooks (id, project_id, url, secret, events, enabled, created_at) \
         VALUES (?, ?, ?, ?, ?, 1, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&body.url)
    .bind(&secret)
    .bind(serde_json::to_string(&body.events).unwrap())
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "webhook.created",
        "webhook",
        Some(&id),
        Some(&project_id),
        None,
        json!({ "url": body.url, "events": body.events }),
    )
    .await;

    let wh = Webhook::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok((StatusCode::CREATED, Json(redact(&wh))))
}

#[derive(Debug, Deserialize)]
pub struct UpdateWebhookBody {
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub events: Option<Vec<String>>,
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub secret: Option<String>,
}

async fn update(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateWebhookBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_admin()?;
    let before = Webhook::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let url = body.url.unwrap_or_else(|| before.url.clone());
    let events = body
        .events
        .clone()
        .unwrap_or_else(|| before.events.clone());
    let enabled = body.enabled.unwrap_or(before.enabled);
    let secret = body.secret.or(before.secret.clone());

    sqlx::query(
        "UPDATE webhooks SET url = ?, events = ?, enabled = ?, secret = ? WHERE id = ?",
    )
    .bind(&url)
    .bind(serde_json::to_string(&events).unwrap())
    .bind(if enabled { 1_i64 } else { 0_i64 })
    .bind(&secret)
    .bind(&id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    let after = Webhook::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    audit::log(
        &state,
        Some(&user.id),
        "webhook.updated",
        "webhook",
        Some(&id),
        before.project_id.as_deref(),
        None,
        crate::audit::diff_payload(redact(&before), redact(&after)),
    )
    .await;
    Ok(Json(redact(&after)))
}

async fn delete(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    user.require_admin()?;
    let before = Webhook::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    sqlx::query("DELETE FROM webhooks WHERE id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "webhook.deleted",
        "webhook",
        Some(&id),
        before.project_id.as_deref(),
        None,
        json!({ "before": redact(&before) }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn test_webhook(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_admin()?;
    let wh = Webhook::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    crate::webhooks_emit::emit(
        &state,
        "webhook.test",
        wh.project_id.as_deref(),
        json!({ "webhook_id": id, "test": true, "actor": user.id }),
    );
    Ok(Json(json!({ "queued": true })))
}

#[derive(Debug, Deserialize)]
pub struct DeliveryQuery {
    #[serde(default)]
    pub limit: Option<i64>,
}

async fn deliveries(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Query(q): Query<DeliveryQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    user.require_admin()?;
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let rows = sqlx::query(
        "SELECT id, webhook_id, event, payload, status_code, response_body, attempt, succeeded, created_at \
         FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at DESC LIMIT ?",
    )
    .bind(&id)
    .bind(limit)
    .fetch_all(&**state.db())
    .await
    .map_err(ApiError::from)?;
    let items: Vec<serde_json::Value> = rows
        .iter()
        .map(|r| {
            let payload: String = r.try_get("payload").unwrap_or_default();
            json!({
                "id": r.try_get::<String, _>("id").unwrap_or_default(),
                "webhook_id": r.try_get::<String, _>("webhook_id").unwrap_or_default(),
                "event": r.try_get::<String, _>("event").unwrap_or_default(),
                "payload": serde_json::from_str::<serde_json::Value>(&payload).unwrap_or_default(),
                "status_code": r.try_get::<Option<i64>, _>("status_code").unwrap_or(None),
                "response_body": r.try_get::<Option<String>, _>("response_body").unwrap_or(None),
                "attempt": r.try_get::<i64, _>("attempt").unwrap_or(0),
                "succeeded": r.try_get::<i64, _>("succeeded").unwrap_or(0) != 0,
                "created_at": r.try_get::<String, _>("created_at").unwrap_or_default(),
            })
        })
        .collect();
    Ok(Json(json!({ "items": items })))
}

fn redact(w: &Webhook) -> serde_json::Value {
    json!({
        "id": w.id,
        "project_id": w.project_id,
        "url": w.url,
        "events": w.events,
        "enabled": w.enabled,
        "last_error": w.last_error,
        "last_delivered_at": w.last_delivered_at,
        "created_at": w.created_at,
    })
}
