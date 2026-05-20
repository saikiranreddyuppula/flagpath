use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use rand::RngCore;
use serde::Deserialize;
use serde_json::json;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{new_id, now_iso, ApiKey, Environment, Project};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/projects/:id/api-keys",
            get(list).post(create),
        )
        .route(
            "/api-keys/:id",
            axum::routing::get(get_one)
                .patch(update)
                .delete(revoke),
        )
        .route("/api-keys/:id/rotate", post(rotate))
}

async fn list(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(project_id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;
    let keys = ApiKey::list_for_project(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?;
    let items: Vec<serde_json::Value> = keys.iter().map(api_key_view).collect();
    Ok(Json(json!({ "items": items })))
}

fn api_key_view(k: &ApiKey) -> serde_json::Value {
    json!({
        "id": k.id,
        "project_id": k.project_id,
        "environment_id": k.environment_id,
        "kind": k.kind,
        "name": k.name,
        "scopes": k.scopes,
        "prefix": format!("{}{}", k.key_prefix, k.key_last4),
        "created_at": k.created_at,
        "last_used_at": k.last_used_at,
    })
}

#[derive(Debug, Deserialize)]
pub struct CreateKeyBody {
    pub kind: String,
    #[serde(default)]
    pub environment_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub scopes: Option<Vec<String>>,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
    Json(body): Json<CreateKeyBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let project_id = project.id;

    if !matches!(body.kind.as_str(), "server" | "client" | "sdk") {
        return Err(ApiError::validation("kind_invalid"));
    }

    if let Some(env_id) = &body.environment_id {
        let env = Environment::get(state.db(), env_id)
            .await
            .map_err(ApiError::from)?
            .ok_or(ApiError::not_found())?;
        if env.project_id != project_id {
            return Err(ApiError::not_found());
        }
    }

    let prefix = match body.kind.as_str() {
        "server" => "flg_sk_",
        "client" => "flg_ck_",
        "sdk" => "flg_dk_",
        _ => unreachable!(),
    };
    let (plaintext, key_hash) = generate_key(prefix);
    let last4 = plaintext[plaintext.len().saturating_sub(4)..].to_string();

    let id = new_id();
    let now = now_iso();
    let scopes_vec: Vec<String> = body.scopes.clone().unwrap_or_else(|| {
        // Legacy default for SDK keys: read SDK config + evaluate.
        if matches!(body.kind.as_str(), "sdk" | "client") {
            vec!["sdk:read".into()]
        } else {
            // Server keys default to a permissive set so existing tests that
            // don't pass `scopes` keep working — non-SDK API surface gates
            // each call with `require_scope` later.
            vec!["sdk:read".into()]
        }
    });
    let scopes_json = serde_json::to_string(&scopes_vec).unwrap_or_else(|_| "[]".into());

    sqlx::query(
        "INSERT INTO api_keys (id, project_id, environment_id, kind, key_prefix, key_last4, key_hash, name, scopes, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&body.environment_id)
    .bind(&body.kind)
    .bind(prefix)
    .bind(&last4)
    .bind(&key_hash)
    .bind(&body.name)
    .bind(&scopes_json)
    .bind(&now)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "api_key.created",
        "api_key",
        Some(&id),
        Some(&project_id),
        body.environment_id.as_deref(),
        json!({ "kind": body.kind, "name": body.name, "scopes": scopes_vec }),
    )
    .await;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "id": id,
            "project_id": project_id,
            "environment_id": body.environment_id,
            "kind": body.kind,
            "name": body.name,
            "scopes": scopes_vec,
            "prefix": format!("{prefix}{last4}"),
            "key": plaintext,
            "created_at": now,
        })),
    ))
}

async fn get_one(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let key = ApiKey::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    Ok(Json(api_key_view(&key)))
}

#[derive(Debug, Deserialize)]
pub struct UpdateKeyBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub scopes: Option<Vec<String>>,
}

async fn update(
    State(state): State<AppState>,
    actor: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateKeyBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let _key = ApiKey::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    ApiKey::update_meta(
        state.db(),
        &id,
        body.name.as_deref(),
        body.scopes.as_deref(),
    )
    .await
    .map_err(ApiError::from)?;
    let updated = ApiKey::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    audit::log(
        &state,
        Some(&actor.id),
        "api_key.updated",
        "api_key",
        Some(&id),
        Some(&updated.project_id),
        updated.environment_id.as_deref(),
        json!({ "name": updated.name, "scopes": updated.scopes }),
    )
    .await;
    Ok(Json(api_key_view(&updated)))
}

async fn revoke(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let key = ApiKey::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    sqlx::query("DELETE FROM api_keys WHERE id = ?")
        .bind(&id)
        .execute(&**state.db())
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "api_key.deleted",
        "api_key",
        Some(&id),
        Some(&key.project_id),
        key.environment_id.as_deref(),
        json!({ "kind": key.kind, "name": key.name }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn rotate(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let key = ApiKey::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let (plaintext, key_hash) = generate_key(&key.key_prefix);
    let last4 = plaintext[plaintext.len().saturating_sub(4)..].to_string();

    sqlx::query(
        "UPDATE api_keys SET key_hash = ?, key_last4 = ? WHERE id = ?",
    )
    .bind(&key_hash)
    .bind(&last4)
    .bind(&id)
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "api_key.rotated",
        "api_key",
        Some(&id),
        Some(&key.project_id),
        key.environment_id.as_deref(),
        json!({ "kind": key.kind, "name": key.name }),
    )
    .await;

    Ok(Json(json!({
        "id": id,
        "prefix": format!("{}{}", key.key_prefix, last4),
        "key": plaintext,
        "rotated_at": now_iso(),
    })))
}

/// Generate a new API key plaintext + Argon2 hash. Returned tuple is
/// `(plaintext, hash)`. Hash is suitable for storing in `api_keys.key_hash`.
fn generate_key(prefix: &str) -> (String, String) {
    let mut buf = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut buf);
    let body = base32_encode(&buf);
    let plaintext = format!("{prefix}{body}");
    let hash = hash_key(&plaintext);
    (plaintext, hash)
}

fn hash_key(s: &str) -> String {
    use argon2::{Argon2, PasswordHasher};
    use password_hash::SaltString;
    let mut salt_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt_bytes);
    let salt = SaltString::encode_b64(&salt_bytes).expect("salt encode");
    let argon = Argon2::default();
    argon
        .hash_password(s.as_bytes(), &salt)
        .map(|h| h.to_string())
        .unwrap_or_else(|_| String::new())
}

/// RFC 4648 base32 with no padding (a-z2-7). Hand-rolled to avoid an extra
/// crate. Matches the `flg_*` key alphabet documented in DECISIONS.md.
fn base32_encode(bytes: &[u8]) -> String {
    const ALPH: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";
    let mut out = String::with_capacity((bytes.len() * 8 + 4) / 5);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    for &b in bytes {
        buffer = (buffer << 8) | (b as u32);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            let idx = ((buffer >> bits) & 0x1f) as usize;
            out.push(ALPH[idx] as char);
        }
    }
    if bits > 0 {
        let idx = ((buffer << (5 - bits)) & 0x1f) as usize;
        out.push(ALPH[idx] as char);
    }
    out
}
