//! HS256 JWT helpers.
//!
//! Issuance and verification both go through a single `JwtKeys` struct held in
//! `AppState`. The auth middleware sets `CURRENT_CLAIMS` task-local for the
//! lifetime of the request handler so `current_jti_and_exp` can return the
//! values needed by `/auth/logout` to deny-list the token without re-parsing
//! it.

use chrono::{DateTime, TimeZone, Utc};
use jsonwebtoken::{
    decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::ApiError;
use crate::state::AppState;

#[derive(Clone)]
pub struct JwtKeys {
    pub encoding: EncodingKey,
    pub decoding: DecodingKey,
    pub algorithm: Algorithm,
}

impl std::fmt::Debug for JwtKeys {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("JwtKeys")
            .field("algorithm", &self.algorithm)
            .finish()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub role: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub pv: i64,
    pub exp: i64,
    pub iat: i64,
    pub jti: String,
}

pub fn build(secret: &str) -> JwtKeys {
    JwtKeys {
        encoding: EncodingKey::from_secret(secret.as_bytes()),
        decoding: DecodingKey::from_secret(secret.as_bytes()),
        algorithm: Algorithm::HS256,
    }
}

/// Sign and return a JWT for a dashboard user. `password_version` is embedded
/// as `pv` so password resets invalidate previously-issued tokens.
pub fn issue(
    state: &AppState,
    user_id: &str,
    role: &str,
    password_version: i64,
    ttl_hours: i64,
) -> anyhow::Result<String> {
    let now = Utc::now();
    let exp = now + chrono::Duration::hours(ttl_hours);
    let claims = Claims {
        sub: user_id.into(),
        role: role.into(),
        email: String::new(),
        pv: password_version,
        exp: exp.timestamp(),
        iat: now.timestamp(),
        jti: Uuid::new_v4().to_string(),
    };
    let header = Header::new(state.jwt_keys.algorithm);
    let token = encode(&header, &claims, &state.jwt_keys.encoding)?;
    Ok(token)
}

pub fn verify(keys: &JwtKeys, token: &str) -> Result<Claims, ApiError> {
    let mut validation = Validation::new(keys.algorithm);
    validation.leeway = 5;
    let data = decode::<Claims>(token, &keys.decoding, &validation)
        .map_err(|_| ApiError::unauthenticated())?;
    Ok(data.claims)
}

tokio::task_local! {
    pub static CURRENT_CLAIMS: Claims;
}

/// Snapshot of the current request's `(jti, exp)`. The auth middleware sets
/// the task-local before invoking the handler; outside that scope this returns
/// `None`.
pub async fn current_jti_and_exp(_state: &AppState) -> Option<(String, DateTime<Utc>)> {
    CURRENT_CLAIMS
        .try_with(|c| {
            let exp = Utc.timestamp_opt(c.exp, 0).single().unwrap_or_else(Utc::now);
            (c.jti.clone(), exp)
        })
        .ok()
}
