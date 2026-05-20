//! Webhook event emission helper.
//!
//! Handlers that produce webhook-eligible events call `emit(...)`. The
//! actual HTTP delivery is performed by `tasks::webhook_dispatcher`, which
//! receives `WebhookEvent`s on an mpsc channel held in `AppState`.

use serde::{Deserialize, Serialize};
use tokio::sync::mpsc::Sender;

use crate::state::AppState;

/// Canonical event names used in webhook subscriptions and audit log
/// resource_type fields. See DECISIONS.md §"Webhook events".
pub mod events {
    pub const FLAG_TOGGLED: &str = "flag.toggled";
    pub const FLAG_TARGETING_UPDATED: &str = "flag.targeting_updated";
    pub const FLAG_CREATED: &str = "flag.created";
    pub const FLAG_DELETED: &str = "flag.deleted";
    pub const SCHEDULED_ROLLOUT_FIRED: &str = "scheduled_rollout.fired";
    pub const PENDING_CHANGE_REQUESTED: &str = "pending_change.requested";
    pub const PENDING_CHANGE_APPROVED: &str = "pending_change.approved";
    pub const PENDING_CHANGE_REJECTED: &str = "pending_change.rejected";
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookEvent {
    pub event: String,
    pub occurred_at: String,
    pub project_id: Option<String>,
    pub payload: serde_json::Value,
}

pub type WebhookSender = Sender<WebhookEvent>;

/// Best-effort send. If the channel has been dropped (e.g. during shutdown)
/// or is full, we log and continue — this path is on the request hot loop.
pub fn emit(state: &AppState, event: &str, project_id: Option<&str>, payload: serde_json::Value) {
    let evt = WebhookEvent {
        event: event.to_string(),
        occurred_at: crate::models::now_iso(),
        project_id: project_id.map(String::from),
        payload,
    };
    if let Some(tx) = state.webhook_tx() {
        if let Err(e) = tx.try_send(evt) {
            tracing::warn!(error = %e, event = event, "webhook emit dropped");
        }
    }
}
