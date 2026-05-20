use std::sync::Arc;
use std::time::Duration;

use parking_lot::RwLock;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, IF_NONE_MATCH};
use serde_json::Value;
use thiserror::Error;

use crate::types::Ruleset;

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("http: {0}")]
    Http(#[from] reqwest::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("status: {0}")]
    Status(u16),
}

#[derive(Clone)]
pub struct ConfigPoller {
    api_key: String,
    base_url: String,
    interval: Duration,
    state: Arc<RwLock<PollerState>>,
}

#[derive(Default)]
struct PollerState {
    etag: Option<String>,
    ruleset: Option<Ruleset>,
}

impl ConfigPoller {
    pub fn new(api_key: impl Into<String>, base_url: impl Into<String>, interval: Duration) -> Self {
        Self {
            api_key: api_key.into(),
            base_url: base_url.into().trim_end_matches('/').to_string(),
            interval,
            state: Arc::new(RwLock::new(PollerState::default())),
        }
    }

    pub fn ruleset(&self) -> Option<Ruleset> {
        self.state.read().ruleset.clone()
    }

    pub fn etag(&self) -> Option<String> {
        self.state.read().etag.clone()
    }

    pub fn fetch_once_blocking(&self) -> Result<bool, ConfigError> {
        let mut headers = HeaderMap::new();
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {}", self.api_key))
                .map_err(|_| ConfigError::Status(400))?,
        );
        if let Some(et) = self.state.read().etag.clone() {
            if let Ok(v) = HeaderValue::from_str(&et) {
                headers.insert(IF_NONE_MATCH, v);
            }
        }

        let url = format!("{}/api/v1/sdk/v1/config", self.base_url);
        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()?;
        let res = client.get(&url).headers(headers).send()?;

        let status = res.status();
        if status.as_u16() == 304 {
            return Ok(false);
        }
        if !status.is_success() {
            tracing::warn!("flagstone: config fetch returned {}", status);
            return Err(ConfigError::Status(status.as_u16()));
        }
        let etag = res
            .headers()
            .get(reqwest::header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());
        let body: Value = res.json()?;
        let rs: Ruleset = serde_json::from_value(body)?;
        let mut st = self.state.write();
        st.ruleset = Some(rs);
        if etag.is_some() {
            st.etag = etag;
        }
        Ok(true)
    }

    pub fn interval(&self) -> Duration {
        self.interval
    }
}
