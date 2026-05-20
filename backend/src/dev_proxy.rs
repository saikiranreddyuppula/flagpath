//! Reverse-proxy non-API requests to a Vite dev server in development.
//!
//! Forwards plain HTTP requests through `reqwest`, and upgrades WebSocket
//! requests via `tokio-tungstenite` so HMR works through `:8080`. Triggered
//! when `FLAGSTONE_DEV=1`.

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Request, State};
use axum::http::header::{CONNECTION, HOST, UPGRADE};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use futures::{SinkExt, StreamExt};
use tokio_tungstenite::tungstenite::Message as TMessage;

use crate::state::AppState;

const HOP_BY_HOP: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
];

pub async fn handle(State(state): State<AppState>, req: Request<Body>) -> Response {
    if is_websocket_upgrade(req.headers()) {
        return upgrade_ws(state, req).await;
    }
    forward_http(&state, req).await
}

fn is_websocket_upgrade(headers: &HeaderMap) -> bool {
    let upgrade = headers
        .get(UPGRADE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false);
    let connection_upgrade = headers
        .get(CONNECTION)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(',').any(|p| p.trim().eq_ignore_ascii_case("upgrade")))
        .unwrap_or(false);
    upgrade && connection_upgrade
}

async fn forward_http(state: &AppState, req: Request<Body>) -> Response {
    let upstream_base = state.config.vite_url.trim_end_matches('/').to_string();
    let path_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".into());
    let url = format!("{upstream_base}{path_query}");

    let method = req.method().clone();
    let headers = req.headers().clone();
    let body_bytes = match axum::body::to_bytes(req.into_body(), 8 * 1024 * 1024).await {
        Ok(b) => b,
        Err(_) => {
            return bad_gateway("failed to buffer request body");
        }
    };

    let client = match reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
    {
        Ok(c) => c,
        Err(e) => return bad_gateway(&format!("reqwest init: {e}")),
    };

    let reqwest_method = match reqwest::Method::from_bytes(method.as_str().as_bytes()) {
        Ok(m) => m,
        Err(_) => reqwest::Method::GET,
    };
    let mut builder = client.request(reqwest_method, &url);
    for (name, value) in headers.iter() {
        if HOP_BY_HOP.iter().any(|h| name.as_str().eq_ignore_ascii_case(h)) {
            continue;
        }
        if name == HOST {
            continue;
        }
        if let Ok(v) = value.to_str() {
            builder = builder.header(name.as_str(), v);
        }
    }
    if !matches!(method, Method::GET | Method::HEAD) {
        builder = builder.body(body_bytes.to_vec());
    }

    let res = match builder.send().await {
        Ok(r) => r,
        Err(_) => {
            return vite_unreachable_response();
        }
    };

    let status = StatusCode::from_u16(res.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut out_headers = HeaderMap::new();
    for (name, value) in res.headers().iter() {
        if HOP_BY_HOP.iter().any(|h| name.as_str().eq_ignore_ascii_case(h)) {
            continue;
        }
        if let (Ok(hn), Ok(hv)) = (
            HeaderName::from_bytes(name.as_str().as_bytes()),
            HeaderValue::from_bytes(value.as_bytes()),
        ) {
            out_headers.insert(hn, hv);
        }
    }
    let body = match res.bytes().await {
        Ok(b) => b,
        Err(e) => return bad_gateway(&format!("vite read body: {e}")),
    };

    let mut response = Response::new(Body::from(body));
    *response.status_mut() = status;
    *response.headers_mut() = out_headers;
    response
}

async fn upgrade_ws(state: AppState, req: Request<Body>) -> Response {
    use axum::extract::FromRequestParts;
    let path_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".into());
    let upstream_base = state
        .config
        .vite_url
        .trim_end_matches('/')
        .replace("http://", "ws://")
        .replace("https://", "wss://");
    let upstream_url = format!("{upstream_base}{path_query}");

    let (mut parts, _body) = req.into_parts();
    let on_upgrade = match WebSocketUpgrade::from_request_parts(&mut parts, &state).await {
        Ok(u) => u,
        Err(_) => return bad_gateway("websocket upgrade failed"),
    };
    on_upgrade.on_upgrade(move |socket| async move {
        if let Err(e) = bridge_ws(socket, &upstream_url).await {
            tracing::warn!(error = %e, "ws bridge ended");
        }
    })
}

async fn bridge_ws(client_ws: WebSocket, upstream_url: &str) -> anyhow::Result<()> {
    let (upstream, _resp) = tokio_tungstenite::connect_async(upstream_url).await?;
    let (mut up_tx, mut up_rx) = upstream.split();
    let (mut cl_tx, mut cl_rx) = client_ws.split();

    let to_upstream = async {
        while let Some(Ok(msg)) = cl_rx.next().await {
            let mapped = match msg {
                Message::Text(t) => TMessage::Text(t),
                Message::Binary(b) => TMessage::Binary(b),
                Message::Ping(p) => TMessage::Ping(p),
                Message::Pong(p) => TMessage::Pong(p),
                Message::Close(_) => TMessage::Close(None),
            };
            if up_tx.send(mapped).await.is_err() {
                break;
            }
        }
    };

    let from_upstream = async {
        while let Some(Ok(msg)) = up_rx.next().await {
            let mapped = match msg {
                TMessage::Text(t) => Message::Text(t),
                TMessage::Binary(b) => Message::Binary(b),
                TMessage::Ping(p) => Message::Ping(p),
                TMessage::Pong(p) => Message::Pong(p),
                TMessage::Close(_) => Message::Close(None),
                TMessage::Frame(_) => continue,
            };
            if cl_tx.send(mapped).await.is_err() {
                break;
            }
        }
    };

    tokio::select! {
        _ = to_upstream => {},
        _ = from_upstream => {},
    }
    Ok(())
}

fn bad_gateway(msg: &str) -> Response {
    (StatusCode::BAD_GATEWAY, msg.to_string()).into_response()
}

fn vite_unreachable_response() -> Response {
    let html = r#"<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Vite not running</title></head>
<body style="font-family: ui-sans-serif, system-ui, sans-serif; padding: 32px;">
<h1>Vite dev server isn't running on <code>:5173</code>.</h1>
<p>Start it with:</p>
<pre>pnpm --dir frontend dev</pre>
</body></html>
"#;
    (
        StatusCode::BAD_GATEWAY,
        [(
            axum::http::header::CONTENT_TYPE,
            HeaderValue::from_static("text/html; charset=utf-8"),
        )],
        html,
    )
        .into_response()
}
