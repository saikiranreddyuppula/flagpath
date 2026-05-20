//! Production-mode static asset serving via `rust-embed`.
//!
//! In release builds the entire `frontend/dist` directory is embedded into the
//! binary at compile time. In debug builds the embed is empty so the dev
//! workflow doesn't require a frontend build — see `dev_proxy::handle` for
//! the dev path. Either way an SPA fallback to `index.html` is honoured for
//! unknown routes.

use axum::body::Body;
use axum::extract::Request;
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
#[cfg(not(debug_assertions))]
use rust_embed::RustEmbed;

const PLACEHOLDER_HTML: &str = r#"<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Flagstone</title></head>
<body style="font-family: ui-sans-serif, system-ui, sans-serif; padding: 32px;">
<h1>Flagstone</h1>
<p>The dashboard bundle has not been built yet.</p>
<p>For development:</p>
<pre>FLAGSTONE_DEV=1 cargo run
pnpm --dir frontend dev</pre>
<p>For production:</p>
<pre>pnpm --dir frontend build
cargo run --release</pre>
</body></html>
"#;

#[cfg(not(debug_assertions))]
#[derive(RustEmbed)]
#[folder = "$CARGO_MANIFEST_DIR/../frontend/dist"]
pub struct Frontend;

// In debug builds we ship an empty embed so `cargo build` doesn't require a
// pre-built frontend bundle. The dev workflow uses `dev_proxy` instead.
#[cfg(debug_assertions)]
pub struct Frontend;

#[cfg(debug_assertions)]
impl Frontend {
    pub fn get(_path: &str) -> Option<rust_embed::EmbeddedFile> {
        None
    }
    pub fn iter() -> std::iter::Empty<std::borrow::Cow<'static, str>> {
        std::iter::empty()
    }
}

pub async fn serve(req: Request<Body>) -> Response {
    let raw = req.uri().path().trim_start_matches('/');
    let path = if raw.is_empty() { "index.html" } else { raw };

    if let Some(file) = Frontend::get(path) {
        return file_response(path, file);
    }

    // SPA fallback — serve index.html so the React router can handle the path.
    if let Some(file) = Frontend::get("index.html") {
        return file_response("index.html", file);
    }

    // No bundle was embedded (debug build, or the operator hasn't run a
    // `pnpm build` yet). Show a placeholder.
    (
        StatusCode::OK,
        [
            (CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8")),
            (CACHE_CONTROL, HeaderValue::from_static("no-cache")),
        ],
        PLACEHOLDER_HTML,
    )
        .into_response()
}

fn file_response(path: &str, file: rust_embed::EmbeddedFile) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let cache_control = if is_immutable_asset(path) {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    let body = file.data.into_owned();
    (
        StatusCode::OK,
        [
            (
                CONTENT_TYPE,
                HeaderValue::from_str(mime.as_ref())
                    .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream")),
            ),
            (
                CACHE_CONTROL,
                HeaderValue::from_static_for_str(cache_control),
            ),
        ],
        body,
    )
        .into_response()
}

fn is_immutable_asset(path: &str) -> bool {
    let lower = path;
    let stem = lower.rsplit('/').next().unwrap_or(lower);
    if stem == "index.html" {
        return false;
    }
    // Detect filenames with an embedded 8+ char hex hash before the extension:
    // e.g. `app-1a2b3c4d.js`, `index.f9c0e1.css`. Two-pass: strip extension,
    // look for a `.` or `-` followed by a long hex run.
    let dot = match stem.rfind('.') {
        Some(i) => i,
        None => return false,
    };
    let head = &stem[..dot];
    let mut last_seg = head.rsplit(|c: char| c == '.' || c == '-');
    let candidate = match last_seg.next() {
        Some(s) => s,
        None => return false,
    };
    if candidate.len() < 8 {
        return false;
    }
    candidate.chars().all(|c| c.is_ascii_hexdigit())
}

trait HeaderValueStr {
    fn from_static_for_str(s: &str) -> HeaderValue;
}

impl HeaderValueStr for HeaderValue {
    fn from_static_for_str(s: &str) -> HeaderValue {
        HeaderValue::from_str(s).unwrap_or_else(|_| HeaderValue::from_static("no-cache"))
    }
}
