//! In-process pub/sub for SDK streaming. A single tokio `broadcast` channel
//! fan-outs `NotifyEvent`s to every connected SSE listener. Each subscriber
//! filters by `env_id` in its own task.
//!
//! The channel is bounded; if a slow subscriber lags behind, it gets a
//! `RecvError::Lagged` and we drop the lag silently in the SSE handler so a
//! lagged client just reconnects and re-fetches the latest config. That is
//! the correct behaviour for cache-invalidation notifications: missing one
//! event is fine as long as the client sees a later one.
//!
//! Cloning a `Notifier` is cheap — it is just an `Arc`. There is exactly one
//! `Notifier` for the process, stored on `AppState`.
//!
//! Cross-process deployments would need an external bus (Redis pub/sub,
//! NATS, etc.) but that is explicitly out of scope for v1.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

/// Capacity of the broadcast channel. Each subscriber buffers up to this
/// many events; if more arrive before the subscriber polls, the oldest
/// events are dropped and the subscriber sees a `Lagged` error. 256 is
/// generous for a feature-flag workload where bursts are rare.
const CHANNEL_CAPACITY: usize = 256;

/// An event broadcast to all SDK stream subscribers. `kind` is currently
/// always `"config_changed"` but is kept as a string so we can add more
/// event types (e.g. `"flag_archived"`) without an enum bump.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotifyEvent {
    pub env_id: String,
    pub kind: String,
}

/// Process-wide broadcaster. Held on `AppState` inside an `Arc`.
#[derive(Debug)]
pub struct Notifier {
    tx: Arc<broadcast::Sender<NotifyEvent>>,
}

impl Notifier {
    pub fn new() -> Self {
        let (tx, _rx) = broadcast::channel(CHANNEL_CAPACITY);
        Self { tx: Arc::new(tx) }
    }

    /// Publish a `config_changed` event for the given environment. Errors
    /// from `broadcast::Sender::send` only occur when there are zero
    /// subscribers — that is the normal idle state, so we ignore the result.
    pub fn notify_env(&self, env_id: &str) {
        let _ = self.tx.send(NotifyEvent {
            env_id: env_id.to_string(),
            kind: "config_changed".to_string(),
        });
    }

    pub fn subscribe(&self) -> broadcast::Receiver<NotifyEvent> {
        self.tx.subscribe()
    }
}

impl Default for Notifier {
    fn default() -> Self {
        Self::new()
    }
}
