use axum::extract::{Query, State};
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new().route("/audit", get(list))
}

#[derive(Debug, Deserialize)]
pub struct AuditQuery {
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub environment_id: Option<String>,
    #[serde(default)]
    pub actor_user_id: Option<String>,
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub resource_type: Option<String>,
    #[serde(default)]
    pub resource_id: Option<String>,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
    #[serde(default)]
    pub cursor: Option<String>,
    #[serde(default)]
    pub limit: Option<i64>,
}

async fn list(
    State(state): State<AppState>,
    _user: AuthUser,
    Query(q): Query<AuditQuery>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let limit = q.limit.unwrap_or(50).clamp(1, 200);

    // Build dynamic WHERE clause. We bind parameters in the same order they
    // are appended to `where_sql` so the indices line up at the driver.
    let mut where_sql = String::from("WHERE 1=1");
    let mut binds: Vec<String> = Vec::new();
    macro_rules! and_eq {
        ($col:literal, $val:expr) => {
            if let Some(v) = $val {
                where_sql.push_str(concat!(" AND ", $col, " = ?"));
                binds.push(v.clone());
            }
        };
    }
    and_eq!("project_id", &q.project_id);
    and_eq!("environment_id", &q.environment_id);
    and_eq!("actor_user_id", &q.actor_user_id);
    and_eq!("action", &q.action);
    and_eq!("resource_type", &q.resource_type);
    and_eq!("resource_id", &q.resource_id);
    if let Some(from) = &q.from {
        where_sql.push_str(" AND created_at >= ?");
        binds.push(from.clone());
    }
    if let Some(to) = &q.to {
        where_sql.push_str(" AND created_at <= ?");
        binds.push(to.clone());
    }
    if let Some(cursor) = &q.cursor {
        // Cursor is "<created_at>|<id>" — strict less-than for desc paging.
        if let Some((ts, id)) = cursor.split_once('|') {
            where_sql.push_str(" AND (created_at < ? OR (created_at = ? AND id < ?))");
            binds.push(ts.to_string());
            binds.push(ts.to_string());
            binds.push(id.to_string());
        }
    }

    let sql = format!(
        "SELECT id, actor_user_id, action, resource_type, resource_id, project_id, environment_id, payload, created_at \
         FROM audit_log {where_sql} ORDER BY created_at DESC, id DESC LIMIT ?",
    );
    let mut query = sqlx::query(&sql);
    for b in &binds {
        query = query.bind(b);
    }
    query = query.bind(limit + 1);

    let rows = query.fetch_all(&**state.db()).await.map_err(ApiError::from)?;

    // Determine cursor — if we got `limit + 1`, the last fetched row is the
    // start of the next page.
    let mut items: Vec<serde_json::Value> = Vec::with_capacity(rows.len());
    let mut next_cursor: serde_json::Value = serde_json::Value::Null;
    let extra = rows.len() > limit as usize;
    let take = if extra { limit as usize } else { rows.len() };
    for r in rows.iter().take(take) {
        items.push(audit_row_to_json(r));
    }
    if extra {
        if let Some(r) = rows.get(take - 1) {
            let ts: String = r.try_get("created_at").unwrap_or_default();
            let id: String = r.try_get("id").unwrap_or_default();
            next_cursor = json!(format!("{ts}|{id}"));
        }
    }

    Ok(Json(json!({ "items": items, "next_cursor": next_cursor })))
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
