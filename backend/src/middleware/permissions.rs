//! Permission-gating middleware. Pulls the `AuthUser` deposited by
//! `auth_jwt::run` and rejects with `forbidden_permission` if the required
//! `<resource>:<action>` is not granted via any of the user's roles.

use axum::extract::Request;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::auth::AuthUser;
use crate::auth::ApiKeyAuth;
use crate::error::ApiError;

/// `axum::middleware::from_fn`-compatible helper: returns a middleware that
/// rejects with `forbidden_permission` unless the authenticated user has the
/// required permission. Use as
///
/// ```ignore
/// .layer(axum::middleware::from_fn(|req, next| async move {
///     middleware::permissions::require_permission("flag", "update")(req, next).await
/// }))
/// ```
pub fn require_permission(
    resource: &'static str,
    action: &'static str,
) -> impl Fn(
    Request,
    Next,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = Response> + Send>>
       + Clone
       + Send
       + Sync
       + 'static {
    move |req: Request, next: Next| {
        let required = format!("{resource}:{action}");
        Box::pin(async move {
            let user = match req.extensions().get::<AuthUser>() {
                Some(u) => u.clone(),
                None => return ApiError::unauthenticated().into_response(),
            };
            if !user.has_permission(&required) {
                return ApiError::forbidden_permission(&required, &user.permissions)
                    .into_response();
            }
            next.run(req).await
        })
    }
}

/// API-key analogue of `require_permission`. Reads the `ApiKeyAuth` extension
/// and rejects with `scope_required` unless the key's scopes contain the
/// requested permission (with the same wildcard semantics).
pub fn require_scope(
    resource: &'static str,
    action: &'static str,
) -> impl Fn(
    Request,
    Next,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = Response> + Send>>
       + Clone
       + Send
       + Sync
       + 'static {
    move |req: Request, next: Next| {
        let required = format!("{resource}:{action}");
        Box::pin(async move {
            let auth = match req.extensions().get::<ApiKeyAuth>() {
                Some(a) => a.clone(),
                None => return ApiError::unauthenticated().into_response(),
            };
            if !crate::models::perm_any_matches(&auth.scopes, &required) {
                return ApiError::scope_required(&required, &auth.scopes).into_response();
            }
            next.run(req).await
        })
    }
}
