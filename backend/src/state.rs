//! Process-shared state injected into every axum handler via `State<AppState>`.
//!
//! Cloning is cheap — every owned field is wrapped in an `Arc` (or already
//! cheap to clone, like `tokio::sync::mpsc::Sender`). The webhook receiver is
//! held in a `Mutex<Option<...>>` so `tasks::spawn_all` can take exclusive
//! ownership exactly once at startup.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tokio::sync::mpsc::{Receiver, Sender};

use crate::config::Config;
use crate::db::DbPool;
use crate::evaluator::Evaluator;
use crate::jwt::JwtKeys;
use crate::middleware::rate_limit::Limiter;
use crate::notify::Notifier;
use crate::webhooks_emit::WebhookEvent;

#[derive(Clone)]
pub struct AppState {
    db: Arc<DbPool>,
    pub config: Arc<Config>,
    pub jwt_keys: Arc<JwtKeys>,
    pub evaluator: Arc<Evaluator>,
    webhook_tx: Sender<WebhookEvent>,
    webhook_rx_holder: Arc<Mutex<Option<Receiver<WebhookEvent>>>>,
    /// Bumped per-environment whenever flag state changes. Used as a
    /// cheap monotonically-increasing counter so the SDK config endpoint can
    /// invalidate cached responses (the actual ETag value is still derived
    /// from the body so cross-process clients stay in sync, but in-process
    /// holders of `AppState` get a quick way to know "something changed").
    etag_bumps: Arc<Mutex<HashMap<String, u64>>>,
    rate_limiter: Option<Arc<Limiter>>,
    pub notifier: Arc<Notifier>,
}

impl AppState {
    pub fn new(
        db: DbPool,
        config: Arc<Config>,
        jwt_keys: Arc<JwtKeys>,
        evaluator: Arc<Evaluator>,
        webhook_tx: Sender<WebhookEvent>,
        webhook_rx: Receiver<WebhookEvent>,
        rate_limiter: Option<Arc<Limiter>>,
    ) -> Self {
        Self {
            db: Arc::new(db),
            config,
            jwt_keys,
            evaluator,
            webhook_tx,
            webhook_rx_holder: Arc::new(Mutex::new(Some(webhook_rx))),
            etag_bumps: Arc::new(Mutex::new(HashMap::new())),
            rate_limiter,
            notifier: Arc::new(Notifier::new()),
        }
    }

    pub fn rate_limiter(&self) -> Option<&Arc<Limiter>> {
        self.rate_limiter.as_ref()
    }

    pub fn db(&self) -> &DbPool {
        &self.db
    }

    pub fn webhook_tx(&self) -> Option<&Sender<WebhookEvent>> {
        Some(&self.webhook_tx)
    }

    /// Take ownership of the webhook receiver. Returns `Some(rx)` exactly once
    /// across the process lifetime; subsequent calls return `None`.
    pub fn take_webhook_rx(&self) -> Option<Receiver<WebhookEvent>> {
        self.webhook_rx_holder.lock().ok().and_then(|mut g| g.take())
    }

    pub fn bump_etag(&self, env_id: &str) {
        if let Ok(mut g) = self.etag_bumps.lock() {
            *g.entry(env_id.to_string()).or_insert(0) += 1;
        }
    }

    pub fn etag_bump(&self, env_id: &str) -> u64 {
        self.etag_bumps
            .lock()
            .ok()
            .and_then(|g| g.get(env_id).copied())
            .unwrap_or(0)
    }
}
