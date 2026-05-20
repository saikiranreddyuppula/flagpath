//! Per-API-key rate limit using the `governor` crate.
//!
//! Keyed by the `ApiKeyContext.id` deposited by the api-key auth middleware,
//! so this middleware MUST be placed downstream of `auth_apikey::layer`.
//! Requests that arrive without an API key context are passed through; the
//! global tower-http timeout will still bound their effect on the server.

use std::num::NonZeroU32;
use std::sync::Arc;

use axum::extract::Request;
use axum::http::StatusCode;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use governor::{
    clock::DefaultClock, state::keyed::DefaultKeyedStateStore, Quota, RateLimiter,
};
use serde_json::json;

use crate::auth::api_key_lookup::ApiKeyContext;
use crate::state::AppState;

pub type Limiter = RateLimiter<String, DefaultKeyedStateStore<String>, DefaultClock>;

pub fn build_limiter(rps: u32, burst: u32) -> Arc<Limiter> {
    let rps_nz = NonZeroU32::new(rps.max(1)).unwrap();
    let burst_nz = NonZeroU32::new(burst.max(rps).max(1)).unwrap();
    let quota = Quota::per_second(rps_nz).allow_burst(burst_nz);
    Arc::new(RateLimiter::keyed(quota))
}

pub async fn run(
    state: AppState,
    req: Request,
    next: Next,
) -> Response {
    if let Some(ctx) = req.extensions().get::<ApiKeyContext>().cloned() {
        if let Some(limiter) = state.rate_limiter() {
            if limiter.check_key(&ctx.id).is_err() {
                let body = json!({
                    "error": {
                        "code": "rate_limited",
                        "message": "rate limit exceeded",
                        "details": null,
                    }
                });
                return (StatusCode::TOO_MANY_REQUESTS, axum::Json(body)).into_response();
            }
        }
    }
    next.run(req).await
}
