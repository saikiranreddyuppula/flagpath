//! `Authorization: Bearer flg_*_*` middleware. Resolves the key against the
//! database and deposits an `ApiKeyContext` in request extensions.

use axum::extract::Request;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::auth::api_key_lookup::{lookup_api_key, ApiKeyContext};
use crate::error::ApiError;
use crate::state::AppState;

pub async fn run(state: AppState, mut req: Request, next: Next) -> Response {
    let token = match bearer_apikey(&req) {
        Some(t) => t,
        None => return ApiError::unauthenticated().into_response(),
    };
    match lookup_api_key(state.db(), &token).await {
        Ok(ctx) => {
            let ctx_for_ext: ApiKeyContext = ctx;
            req.extensions_mut().insert(ctx_for_ext);
            next.run(req).await
        }
        Err(e) => e.into_response(),
    }
}

fn bearer_apikey(req: &Request) -> Option<String> {
    let h = req.headers().get(axum::http::header::AUTHORIZATION)?;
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
