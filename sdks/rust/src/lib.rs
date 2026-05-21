//! Flagpath Rust SDK.
//!
//! Loads `core.wasm` (built by `sdks/core-go`) via `wasmtime` and evaluates
//! flags locally. See <https://github.com/saikiranreddyuppula/flagpath> for the
//! evaluator contract.

#![allow(clippy::needless_doctest_main)]

pub mod config;
pub mod eval;
pub mod types;

#[cfg(feature = "openfeature")]
pub mod openfeature;

#[cfg(feature = "openfeature")]
pub use crate::openfeature::FlagpathProvider;

use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use chrono::Utc;
use parking_lot::Mutex;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION};
use serde_json::{json, Value};

pub use crate::config::{ConfigError, ConfigPoller};
pub use crate::eval::{EvalError, WasmEvaluator};
pub use crate::types::{EvalContext, EvalResult, Reason, Ruleset};

const FLUSH_AT_EVENTS: usize = 100;
const FLUSH_INTERVAL: Duration = Duration::from_secs(30);

/// Configuration for [`Client::new`].
#[derive(Debug, Clone)]
pub struct ClientOptions {
    pub api_key: String,
    pub base_url: String,
    pub poll_interval: Duration,
    pub wasm_path: Option<PathBuf>,
}

impl ClientOptions {
    pub fn new(api_key: impl Into<String>) -> Self {
        Self {
            api_key: api_key.into(),
            base_url: "http://localhost:8080".to_string(),
            poll_interval: Duration::from_secs(30),
            wasm_path: None,
        }
    }

    pub fn base_url(mut self, url: impl Into<String>) -> Self {
        self.base_url = url.into();
        self
    }

    pub fn poll_interval(mut self, interval: Duration) -> Self {
        self.poll_interval = interval;
        self
    }

    pub fn wasm_path(mut self, p: impl Into<PathBuf>) -> Self {
        self.wasm_path = Some(p.into());
        self
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ClientError {
    #[error("invalid api key (must start with flg_sk_, flg_ck_, or flg_dk_)")]
    InvalidApiKey,
    #[error("core.wasm not found - run `make -C sdks/core-go wasm`")]
    WasmMissing,
    #[error(transparent)]
    Eval(#[from] EvalError),
    #[error(transparent)]
    Config(#[from] ConfigError),
    #[error(transparent)]
    Http(#[from] reqwest::Error),
}

pub struct Client {
    opts: ClientOptions,
    evaluator: Mutex<Option<WasmEvaluator>>,
    poller: ConfigPoller,
    events: Mutex<Vec<types::AnalyticsEvent>>,
    stop: Arc<AtomicBool>,
    handles: Mutex<Vec<JoinHandle<()>>>,
    started: AtomicBool,
}

impl Client {
    pub fn new(opts: ClientOptions) -> Result<Self, ClientError> {
        if !(opts.api_key.starts_with("flg_sk_")
            || opts.api_key.starts_with("flg_ck_")
            || opts.api_key.starts_with("flg_dk_"))
        {
            return Err(ClientError::InvalidApiKey);
        }
        let poller = ConfigPoller::new(
            opts.api_key.clone(),
            opts.base_url.clone(),
            opts.poll_interval,
        );
        Ok(Self {
            opts,
            evaluator: Mutex::new(None),
            poller,
            events: Mutex::new(Vec::new()),
            stop: Arc::new(AtomicBool::new(false)),
            handles: Mutex::new(Vec::new()),
            started: AtomicBool::new(false),
        })
    }

    pub fn start(self: &Arc<Self>) -> Result<(), ClientError> {
        if self.started.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        let path = match self.opts.wasm_path.clone() {
            Some(p) => p,
            None => default_wasm_path().ok_or(ClientError::WasmMissing)?,
        };
        if !path.exists() {
            return Err(ClientError::WasmMissing);
        }
        let evaluator = WasmEvaluator::from_path(&path)?;
        *self.evaluator.lock() = Some(evaluator);

        let _ = self.poller.fetch_once_blocking();

        let me = Arc::clone(self);
        let poll_handle = thread::Builder::new()
            .name("flagpath-poll".into())
            .spawn(move || me.poll_loop())
            .expect("thread");
        let me2 = Arc::clone(self);
        let flush_handle = thread::Builder::new()
            .name("flagpath-flush".into())
            .spawn(move || me2.flush_loop())
            .expect("thread");
        self.handles.lock().push(poll_handle);
        self.handles.lock().push(flush_handle);
        Ok(())
    }

    fn poll_loop(self: Arc<Self>) {
        let interval = self.poller.interval();
        while !self.stop.load(Ordering::SeqCst) {
            thread::sleep(interval);
            if self.stop.load(Ordering::SeqCst) {
                break;
            }
            if let Err(err) = self.poller.fetch_once_blocking() {
                tracing::warn!("flagpath: poll error: {err}");
            }
        }
    }

    fn flush_loop(self: Arc<Self>) {
        while !self.stop.load(Ordering::SeqCst) {
            thread::sleep(FLUSH_INTERVAL);
            if self.stop.load(Ordering::SeqCst) {
                break;
            }
            self.flush_events();
        }
    }

    pub fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
        let mut handles = self.handles.lock();
        while let Some(h) = handles.pop() {
            let _ = h.join();
        }
        self.flush_events();
    }

    pub fn evaluate(&self, flag_key: &str, context: &EvalContext) -> EvalResult {
        let ruleset = match self.poller.ruleset() {
            Some(rs) => rs,
            None => {
                return EvalResult {
                    variant: String::new(),
                    value: Value::Null,
                    reason: Reason::error("NO_RULESET"),
                    flag_version: None,
                }
            }
        };
        let mut guard = self.evaluator.lock();
        let ev = match guard.as_mut() {
            Some(ev) => ev,
            None => {
                return EvalResult {
                    variant: String::new(),
                    value: Value::Null,
                    reason: Reason::error("NO_EVALUATOR"),
                    flag_version: None,
                }
            }
        };
        match ev.evaluate(&ruleset, flag_key, context) {
            Ok(r) => {
                self.record(flag_key, &r.variant);
                r
            }
            Err(err) => {
                tracing::warn!("flagpath: eval err {err}");
                EvalResult {
                    variant: String::new(),
                    value: Value::Null,
                    reason: Reason::error("EVAL_ERROR"),
                    flag_version: None,
                }
            }
        }
    }

    pub fn bool_variation(&self, flag_key: &str, ctx: &EvalContext, default: bool) -> bool {
        let r = self.evaluate(flag_key, ctx);
        if r.reason.is_error() {
            return default;
        }
        r.value.as_bool().unwrap_or(default)
    }

    pub fn string_variation(&self, flag_key: &str, ctx: &EvalContext, default: String) -> String {
        let r = self.evaluate(flag_key, ctx);
        if r.reason.is_error() {
            return default;
        }
        r.value.as_str().map(|s| s.to_string()).unwrap_or(default)
    }

    pub fn number_variation(&self, flag_key: &str, ctx: &EvalContext, default: f64) -> f64 {
        let r = self.evaluate(flag_key, ctx);
        if r.reason.is_error() {
            return default;
        }
        r.value.as_f64().unwrap_or(default)
    }

    pub fn json_variation(&self, flag_key: &str, ctx: &EvalContext, default: Value) -> Value {
        let r = self.evaluate(flag_key, ctx);
        if r.reason.is_error() {
            return default;
        }
        if r.value.is_null() {
            default
        } else {
            r.value
        }
    }

    fn record(&self, flag_key: &str, variant: &str) {
        let mut buf = self.events.lock();
        buf.push(types::AnalyticsEvent {
            flag_key: flag_key.to_string(),
            variant: variant.to_string(),
            ts: Utc::now().to_rfc3339(),
        });
        if buf.len() >= FLUSH_AT_EVENTS {
            drop(buf);
            self.flush_events();
        }
    }

    pub fn flush_events(&self) {
        let mut buf = self.events.lock();
        if buf.is_empty() {
            return;
        }
        let drained: Vec<_> = buf.drain(..).collect();
        drop(buf);
        let body = json!({ "events": drained });
        let mut headers = HeaderMap::new();
        if let Ok(v) = HeaderValue::from_str(&format!("Bearer {}", self.opts.api_key)) {
            headers.insert(AUTHORIZATION, v);
        }
        let url = format!(
            "{}/api/v1/sdk/v1/events",
            self.opts.base_url.trim_end_matches('/')
        );
        let client = match reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
        {
            Ok(c) => c,
            Err(err) => {
                tracing::warn!("flagpath: http build err {err}");
                return;
            }
        };
        if let Err(err) = client.post(&url).headers(headers).json(&body).send() {
            tracing::warn!("flagpath: events POST failed: {err}");
        }
    }
}

fn default_wasm_path() -> Option<PathBuf> {
    let here = std::env::current_dir().ok()?;
    let candidates = [
        here.join("sdks/core-go/dist/core.wasm"),
        here.join("../core-go/dist/core.wasm"),
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .map(|p| p.join("core-go/dist/core.wasm"))
            .unwrap_or_default(),
    ];
    candidates.into_iter().find(|p| p.exists())
}
