//! API key lookup used by the SDK auth extractor.
//!
//! Foundation's apikey middleware calls `lookup_api_key(db, full)` with the
//! full plaintext from the `Authorization: Bearer ...` header. We:
//! 1. Identify the kind from the prefix (`flg_sk_`, `flg_ck_`, `flg_dk_`).
//! 2. Filter candidate rows by `key_prefix` + `key_last4`.
//! 3. Verify the full key against the stored argon2 hash via
//!    `crate::api_key::verify`.
//! 4. On match, best-effort touch `last_used_at` and return the context.

use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use serde::{Deserialize, Serialize};

use crate::db::DbPool;
use crate::error::ApiError;
use crate::models::ApiKey;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApiKeyContext {
    /// API-key row id. Some callers also access this via `.id`.
    pub id: String,
    /// Alias retained for compatibility with older call sites.
    #[serde(skip)]
    pub key_id: String,
    pub project_id: String,
    pub environment_id: Option<String>,
    pub kind: String,
    /// Permission strings authorising non-SDK API calls. SDK keys default to
    /// the legacy `["sdk:read"]` scope unless explicitly extended.
    #[serde(default)]
    pub scopes: Vec<String>,
}

#[axum::async_trait]
impl<S> FromRequestParts<S> for ApiKeyContext
where
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        parts
            .extensions
            .get::<ApiKeyContext>()
            .cloned()
            .ok_or_else(ApiError::unauthenticated)
    }
}

pub async fn lookup_api_key(db: &DbPool, full: &str) -> Result<ApiKeyContext, ApiError> {
    if full.len() < 11 {
        return Err(ApiError::unauthenticated());
    }
    let prefix = if full.starts_with("flg_sk_") {
        "flg_sk_"
    } else if full.starts_with("flg_ck_") {
        "flg_ck_"
    } else if full.starts_with("flg_dk_") {
        "flg_dk_"
    } else {
        return Err(ApiError::unauthenticated());
    };

    let last4 = &full[full.len().saturating_sub(4)..];

    let candidates = ApiKey::list_by_prefix(db, prefix)
        .await
        .map_err(ApiError::from)?;

    for k in candidates {
        if k.key_last4 != last4 {
            continue;
        }
        if crate::api_key::verify(full, &k.key_hash) {
            // Best-effort: ignore errors so a transient DB failure can't kill
            // the request hot path.
            ApiKey::touch_last_used(db, &k.id).await;
            // Backwards-compat: any pre-RBAC SDK key (no scopes set) can still
            // hit /sdk/v1/* — synthesise the legacy `sdk:read` permission.
            let scopes = if k.scopes.is_empty() && k.kind == "sdk" {
                vec!["sdk:read".to_string()]
            } else if k.scopes.is_empty() {
                // server/client keys default to sdk:read for legacy parity.
                vec!["sdk:read".to_string()]
            } else {
                k.scopes.clone()
            };
            return Ok(ApiKeyContext {
                id: k.id.clone(),
                key_id: k.id,
                project_id: k.project_id,
                environment_id: k.environment_id,
                kind: k.kind,
                scopes,
            });
        }
    }

    Err(ApiError::unauthenticated())
}

/// Enforce that an API-key request carries the named SDK scope.
///
/// Vocabulary (per docs/RBAC_SPEC.md addendum):
/// - `"read"`     — required for `/sdk/v1/config`
/// - `"evaluate"` — required for `/sdk/v1/evaluate`
/// - `"events"`   — required for `/sdk/v1/events`
///
/// Empty scopes (back-compat with pre-RBAC keys) or the legacy `"sdk:read"`
/// wildcard mean "all SDK scopes". Wildcard `*` or `*:*` also passes.
pub fn require_scope(key: &ApiKeyContext, scope: &str) -> Result<(), ApiError> {
    if key.scopes.is_empty() {
        return Ok(());
    }
    for s in &key.scopes {
        if s == scope || s == "*" || s == "*:*" || s == "sdk:read" {
            return Ok(());
        }
        // Accept fully-qualified `sdk:<scope>` form in case future keys store
        // the namespaced variant.
        if let Some((ns, action)) = s.split_once(':') {
            if (ns == "sdk" || ns == "*") && (action == scope || action == "*") {
                return Ok(());
            }
        }
    }
    Err(ApiError::scope_required(scope, &key.scopes))
}
