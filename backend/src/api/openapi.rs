//! OpenAPI 3.1 spec + Swagger UI.
//!
//! The spec is hand-written in `docs/openapi.json`, embedded into the binary
//! at compile time via `include_str!`, and served at three URLs (all mounted
//! under `/api/v1` by the parent router):
//!
//! - `GET /openapi.json` — the spec as JSON (content-type `application/json`).
//! - `GET /openapi.yaml` — best-effort JSON-as-YAML view (uses JSON's
//!   subset compatibility with YAML 1.2 — valid YAML loaders parse pretty-
//!   printed JSON).
//! - `GET /docs` — a tiny self-contained HTML page that loads swagger-ui-dist
//!   from a public CDN and points it at `./openapi.json` (relative to the
//!   page URL, so it resolves to the same `/api/v1/openapi.json`).
//!
//! No new dependencies are required; the spec is treated as an opaque string
//! at this layer.

use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;

use crate::state::AppState;

/// Raw OpenAPI 3.1 JSON spec. Edited by hand alongside the API surface.
const OPENAPI_JSON: &str = include_str!("../../../docs/openapi.json");

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/openapi.json", get(serve_json))
        .route("/openapi.yaml", get(serve_yaml))
        .route("/docs", get(serve_docs))
}

async fn serve_json() -> Response {
    (
        StatusCode::OK,
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json"),
        )],
        OPENAPI_JSON,
    )
        .into_response()
}

async fn serve_yaml() -> Response {
    // Every well-formed JSON document is also a valid YAML 1.2 document.
    // Serving the same bytes under `application/yaml` is a deliberate
    // simplification — clients that want strict YAML still parse fine.
    (
        StatusCode::OK,
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/yaml; charset=utf-8"),
        )],
        OPENAPI_JSON,
    )
        .into_response()
}

async fn serve_docs() -> Response {
    let html = SWAGGER_UI_HTML;
    (
        StatusCode::OK,
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/html; charset=utf-8"),
        )],
        html,
    )
        .into_response()
}

const SWAGGER_UI_HTML: &str = r##"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Flagstone API Reference</title>
<link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
<style>
  body { margin: 0; background: #fafafa; }
  .topbar { display: none; }
</style>
</head>
<body>
<div id="swagger-ui"></div>
<script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
<script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-standalone-preset.js" crossorigin></script>
<script>
  window.addEventListener("load", function () {
    window.ui = SwaggerUIBundle({
      // Resolves to /api/v1/openapi.json (same mount as this page).
      url: "./openapi.json",
      dom_id: "#swagger-ui",
      deepLinking: true,
      presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
      plugins: [SwaggerUIBundle.plugins.DownloadUrl],
      layout: "StandaloneLayout",
      persistAuthorization: true,
      tryItOutEnabled: true
    });
  });
</script>
</body>
</html>
"##;
