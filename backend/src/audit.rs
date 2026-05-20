//! Audit logging helper.
//!
//! Every mutating handler should call `audit::log(...)` after the change is
//! committed. The DB write is best-effort (errors only logged) so an audit
//! infrastructure problem can't take down the API.

use serde_json::Value as Json;

use crate::models::{new_id, now_iso};
use crate::state::AppState;

/// Append-only insert into `audit_log`. Best-effort: a failed write logs and
/// returns `Ok(())` — we don't want a missing audit row to roll back the
/// caller's primary mutation.
pub async fn log(
    state: &AppState,
    actor_user_id: Option<&str>,
    action: &str,
    resource_type: &str,
    resource_id: Option<&str>,
    project_id: Option<&str>,
    environment_id: Option<&str>,
    payload: Json,
) {
    let id = new_id();
    let now = now_iso();
    let payload_str = payload.to_string();

    let res = sqlx::query(
        "INSERT INTO audit_log \
         (id, actor_user_id, action, resource_type, resource_id, project_id, environment_id, payload, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(actor_user_id)
    .bind(action)
    .bind(resource_type)
    .bind(resource_id)
    .bind(project_id)
    .bind(environment_id)
    .bind(&payload_str)
    .bind(&now)
    .execute(&**state.db())
    .await;

    if let Err(e) = res {
        tracing::warn!(error = %e, action, "audit log write failed");
    }
}

/// Convenience wrapper for the common `{"before": {...}, "after": {...}}`
/// payload shape expected by API.md §11.1.
pub fn diff_payload(before: Json, after: Json) -> Json {
    serde_json::json!({ "before": before, "after": after })
}

/// Same as `diff_payload` but with a `meta` object stitched in (used by
/// approve/reject to record the reviewer).
pub fn diff_payload_with_meta(before: Json, after: Json, meta: Json) -> Json {
    serde_json::json!({ "before": before, "after": after, "meta": meta })
}
