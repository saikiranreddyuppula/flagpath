//! `Authorization: Bearer <jwt>` middleware.
//!
//! On success: deposits an `AuthUser` into request extensions (for the
//! `auth::AuthUser` extractor) and runs the inner handler within the
//! `crate::jwt::CURRENT_CLAIMS` task-local scope so `/auth/logout` can
//! deny-list the active token without re-parsing the header.

use axum::extract::Request;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{JwtDenylistEntry, User};
use crate::state::AppState;

pub async fn run(state: AppState, mut req: Request, next: Next) -> Response {
    let path = req.uri().path().to_string();
    if is_public(&path) {
        return next.run(req).await;
    }
    let token = match bearer_token(&req) {
        Some(t) => t,
        None => return ApiError::unauthenticated().into_response(),
    };
    match authenticate(&state, &token).await {
        Ok((user, claims)) => {
            // Force-password-change gate: a freshly-bootstrapped admin (or
            // any user with `must_change_password=true`) is locked out of
            // every endpoint except /auth/me, /auth/change-password, and
            // /auth/logout until the password is rotated. Without this gate
            // the bootstrap user could read or mutate everything before
            // changing the logged-in-the-clear bootstrap password.
            if user.must_change_password && !is_password_change_allowed(&path) {
                return ApiError::with_status(
                    axum::http::StatusCode::FORBIDDEN,
                    "must_change_password",
                )
                .into_response();
            }
            req.extensions_mut().insert(user);
            crate::jwt::CURRENT_CLAIMS
                .scope(claims, async move { next.run(req).await })
                .await
        }
        Err(e) => e.into_response(),
    }
}

fn is_public(path: &str) -> bool {
    matches!(
        path,
        "/api/v1/auth/login"
            | "/api/v1/_health"
            | "/api/v1/openapi.json"
            | "/api/v1/openapi.yaml"
            | "/api/v1/docs"
            | "/auth/login"
            | "/_health"
            | "/openapi.json"
            | "/openapi.yaml"
            | "/docs"
    )
}

fn is_password_change_allowed(path: &str) -> bool {
    matches!(
        path,
        "/api/v1/auth/me"
            | "/api/v1/auth/change-password"
            | "/api/v1/auth/logout"
            | "/auth/me"
            | "/auth/change-password"
            | "/auth/logout"
    )
}

async fn authenticate(
    state: &AppState,
    token: &str,
) -> Result<(AuthUser, crate::jwt::Claims), ApiError> {
    let claims = crate::jwt::verify(&state.jwt_keys, token)?;
    if JwtDenylistEntry::contains(state.db(), &claims.jti)
        .await
        .map_err(ApiError::from)?
    {
        return Err(ApiError::unauthenticated());
    }
    let user = User::get(state.db(), &claims.sub)
        .await
        .map_err(ApiError::from)?
        .ok_or_else(ApiError::unauthenticated)?;
    if user.password_version != claims.pv {
        return Err(ApiError::unauthenticated());
    }
    if !user.is_active {
        return Err(ApiError::unauthenticated());
    }
    let auth_user = AuthUser::from_user_with_roles(state.db(), &user)
        .await
        .map_err(ApiError::from)?;
    Ok((auth_user, claims))
}

fn bearer_token(req: &Request) -> Option<String> {
    let h = req.headers().get(axum::http::header::AUTHORIZATION)?;
    let s = h.to_str().ok()?;
    let prefix = "Bearer ";
    if !s.starts_with(prefix) {
        return None;
    }
    let rest = &s[prefix.len()..];
    if rest.starts_with("flg_") {
        return None;
    }
    Some(rest.to_string())
}
