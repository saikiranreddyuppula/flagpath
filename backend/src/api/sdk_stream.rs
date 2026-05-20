//! `GET /sdk/v1/stream` — Server-Sent Events endpoint that pushes
//! `config_changed` notifications to subscribed SDKs so they can refresh
//! their cached ruleset immediately rather than waiting for the next poll.
//!
//! Auth: this endpoint does NOT go through the `auth_apikey` middleware
//! because browser `EventSource` cannot set custom request headers. Instead
//! the handler reads the SDK key from either the `Authorization: Bearer ...`
//! header (preferred, server-to-server) or the `?apiKey=...` query string
//! (browser fallback) and resolves it via `auth::lookup_api_key` itself.
//!
//! Event types emitted:
//!  - `ready`           — single event on connect, body `{ env_id, ts }`.
//!  - `config_changed`  — every time `Notifier::notify_env(this env)` fires.
//!  - `ping`            — keep-alive comments emitted by axum's
//!                        `KeepAlive` so proxies don't drop the idle
//!                        connection.

use std::convert::Infallible;
use std::time::Duration;

use axum::extract::{Query, State};
use axum::http::header::{HeaderName, HeaderValue, AUTHORIZATION, CACHE_CONTROL};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use futures::stream::{self, Stream, StreamExt};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::broadcast::error::RecvError;

use crate::auth::api_key_lookup::{lookup_api_key, ApiKeyContext};
use crate::error::ApiError;
use crate::models::now_iso;
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new().route("/sdk/v1/stream", get(stream))
}

#[derive(Debug, Deserialize)]
pub struct StreamQuery {
    #[serde(rename = "apiKey")]
    pub api_key: Option<String>,
}

async fn stream(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<StreamQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let auth = auth_apikey_for_stream(&state, &headers, q.api_key.as_deref()).await?;

    let env_id = auth
        .environment_id
        .clone()
        .ok_or_else(|| ApiError::with_status(StatusCode::FORBIDDEN, "key_not_env_scoped"))?;

    // Best-effort touch so dashboards can see the key is live.
    crate::api::sdk::touch_last_used(&state, &auth.id).await;

    let ready_payload = json!({ "env_id": env_id, "ts": now_iso() }).to_string();
    let ready_event = Event::default().event("ready").data(ready_payload);
    let ready_stream = stream::iter(std::iter::once(Ok::<_, Infallible>(ready_event)));

    let env_for_filter = env_id.clone();
    let rx = state.notifier.subscribe();
    // Convert `broadcast::Receiver` -> `Stream` via `unfold`. We deliberately
    // avoid the `tokio-stream` `BroadcastStream` wrapper because that crate
    // isn't already a dependency. Lagged-receiver errors are swallowed: a
    // slow consumer will simply miss a notification, which is fine because
    // the SDK will refetch the latest ruleset on the next event or on
    // reconnect. End-of-stream (`Closed`) terminates the SSE response.
    let notify_stream = stream::unfold(rx, |mut rx| async move {
        loop {
            match rx.recv().await {
                Ok(evt) => return Some((Some(evt), rx)),
                Err(RecvError::Lagged(_)) => continue,
                Err(RecvError::Closed) => return None,
            }
        }
    })
    .filter_map(move |maybe_evt| {
        let env = env_for_filter.clone();
        async move {
            let evt = maybe_evt?;
            if evt.env_id != env {
                return None;
            }
            let payload = json!({ "env_id": evt.env_id, "ts": now_iso() }).to_string();
            Some(Ok::<_, Infallible>(
                Event::default().event(&evt.kind).data(payload),
            ))
        }
    });

    let body: std::pin::Pin<Box<dyn Stream<Item = Result<Event, Infallible>> + Send>> =
        Box::pin(ready_stream.chain(notify_stream));

    // KeepAlive emits an SSE comment line every 25s so intermediate proxies
    // (and the browser's own idle timeout) don't close the socket. The
    // comment text is "ping" purely for log-readability.
    let sse = Sse::new(body).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(25))
            .text("ping"),
    );

    let mut resp = sse.into_response();
    let h = resp.headers_mut();
    h.insert(CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    // nginx/ingress hint: do not buffer this response body.
    h.insert(
        HeaderName::from_static("x-accel-buffering"),
        HeaderValue::from_static("no"),
    );

    Ok(resp)
}

/// Resolve an SDK API key from either the `Authorization: Bearer ...`
/// header (server-to-server) or the `?apiKey=...` query string (browser
/// `EventSource`, which cannot set headers). Delegates to the canonical
/// `auth::lookup_api_key` so the verification logic matches the standard
/// middleware exactly.
async fn auth_apikey_for_stream(
    state: &AppState,
    headers: &HeaderMap,
    query_key: Option<&str>,
) -> Result<ApiKeyContext, ApiError> {
    let token = bearer_from_header(headers)
        .or_else(|| query_key.map(|s| s.to_string()))
        .filter(|t| t.starts_with("flg_"))
        .ok_or_else(ApiError::unauthenticated)?;
    lookup_api_key(state.db(), &token).await
}

fn bearer_from_header(headers: &HeaderMap) -> Option<String> {
    let h = headers.get(AUTHORIZATION)?;
    let s = h.to_str().ok()?;
    let prefix = "Bearer ";
    if !s.starts_with(prefix) {
        return None;
    }
    let rest = &s[prefix.len()..];
    if !rest.starts_with("flg_") {
        return None;
    }
    Some(rest.to_string())
}
