//! Compose the full axum router from the per-domain `api::*::routes()`
//! sub-routers.

use std::time::Duration;

use axum::extract::DefaultBodyLimit;
use axum::http::header::{HeaderName, HeaderValue};
use axum::http::Method;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::Router;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{Any, CorsLayer};
use tower_http::set_header::SetResponseHeaderLayer;
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::TraceLayer;

use crate::middleware as mw;
use crate::state::AppState;

pub fn app(state: AppState) -> anyhow::Result<Router> {
    let s_jwt = state.clone();
    let s_apikey = state.clone();
    let s_rate = state.clone();

    // SDK routes use API-key auth + per-key rate limiting.
    let sdk_routes = crate::api::sdk::routes()
        .layer(axum::middleware::from_fn(move |req, next| {
            let s = s_rate.clone();
            async move { mw::rate_limit::run(s, req, next).await }
        }))
        .layer(axum::middleware::from_fn(move |req, next| {
            let s = s_apikey.clone();
            async move { mw::auth_apikey::run(s, req, next).await }
        }));

    // SDK streaming endpoint. EventSource cannot set headers, so this route
    // accepts the API key from either `Authorization: Bearer ...` or
    // `?apiKey=...` and does its own lookup. It must therefore NOT sit behind
    // the standard `auth_apikey` middleware.
    let sdk_stream_routes = crate::api::sdk_stream::routes();

    // Dashboard routes — JWT-authenticated, with `/auth/login` and `/_health`
    // explicitly allow-listed inside the middleware.
    let dashboard = Router::new()
        .merge(crate::api::auth::routes())
        .merge(crate::api::users::routes())
        .merge(crate::api::roles::routes())
        .merge(crate::api::projects::routes())
        .merge(crate::api::project_roles::routes())
        .merge(crate::api::environments::routes())
        .merge(crate::api::flags::routes())
        .merge(crate::api::segments::routes())
        .merge(crate::api::api_keys::routes())
        .merge(crate::api::audit::routes())
        .merge(crate::api::analytics::routes())
        .merge(crate::api::experiments::routes())
        .merge(crate::api::governance::routes())
        .merge(crate::api::teams::routes())
        .merge(crate::api::webhooks::routes())
        .merge(crate::api::scheduled_rollouts::routes())
        .merge(crate::api::pending_changes::routes())
        .merge(crate::api::openapi::routes())
        .route("/_health", get(health))
        .layer(axum::middleware::from_fn(move |req, next| {
            let s = s_jwt.clone();
            async move { mw::auth_jwt::run(s, req, next).await }
        }));

    let api = Router::new()
        .merge(dashboard)
        .merge(sdk_routes)
        .merge(sdk_stream_routes);

    let cors = if state.config.dev || state.config.allowed_origins.is_empty() {
        CorsLayer::new()
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers(Any)
            .allow_origin(Any)
    } else {
        let origins = state
            .config
            .allowed_origins
            .iter()
            .map(|origin| origin.parse::<HeaderValue>())
            .collect::<Result<Vec<_>, _>>()?;
        anyhow::ensure!(
            !origins.iter().any(|origin| origin == "*"),
            "ALLOWED_ORIGINS expects specific origins, or leave it empty to allow all"
        );
        CorsLayer::new()
            .allow_methods([
                Method::GET,
                Method::POST,
                Method::PATCH,
                Method::DELETE,
                Method::OPTIONS,
            ])
            .allow_headers(Any)
            .allow_origin(origins)
    };

    // Defense-in-depth response headers. The first three (`nosniff`, `DENY`,
    // `strict-origin-when-cross-origin`) are universally safe and applied
    // unconditionally. HSTS is opt-in via `ENABLE_HSTS=true` because asserting
    // it over a plain-HTTP deployment can lock browsers out for a year.
    let security_headers = tower::ServiceBuilder::new()
        .layer(SetResponseHeaderLayer::if_not_present(
            HeaderName::from_static("x-content-type-options"),
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            HeaderName::from_static("x-frame-options"),
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            HeaderName::from_static("referrer-policy"),
            HeaderValue::from_static("strict-origin-when-cross-origin"),
        ));

    let mut router = Router::new()
        .nest("/api/v1", api)
        .fallback(fallback)
        .with_state(state.clone())
        .layer(axum::middleware::from_fn(mw::request_id::layer))
        .layer(TraceLayer::new_for_http())
        .layer(CompressionLayer::new())
        .layer(security_headers)
        .layer(cors)
        .layer(TimeoutLayer::with_status_code(
            axum::http::StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(30),
        ))
        .layer(DefaultBodyLimit::max(2 * 1024 * 1024));

    if std::env::var("ENABLE_HSTS")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes" | "on"))
        .unwrap_or(false)
    {
        router = router.layer(SetResponseHeaderLayer::if_not_present(
            HeaderName::from_static("strict-transport-security"),
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        ));
    }

    Ok(router)
}

async fn health(axum::extract::State(state): axum::extract::State<AppState>) -> impl IntoResponse {
    let check = sqlx::query("SELECT 1").execute(state.db().inner());
    match tokio::time::timeout(Duration::from_secs(2), check).await {
        Ok(Ok(_)) => (axum::http::StatusCode::OK, "ok"),
        _ => (axum::http::StatusCode::SERVICE_UNAVAILABLE, "unavailable"),
    }
}

async fn fallback(
    axum::extract::State(state): axum::extract::State<AppState>,
    req: axum::extract::Request,
) -> axum::response::Response {
    if state.config.dev {
        crate::dev_proxy::handle(axum::extract::State(state), req).await
    } else {
        crate::embed::serve(req).await
    }
}
