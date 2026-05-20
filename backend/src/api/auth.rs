//! `/auth/*` routes — login, logout, change-password, /me.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Mutex;
use std::time::{Duration as StdDuration, Instant};

use axum::extract::{ConnectInfo, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{Duration, Utc};
use once_cell::sync::Lazy;
use serde::Deserialize;
use serde_json::json;

use crate::audit;
use crate::auth::login::{verify_credentials, LoginResponse, PublicUser};
use crate::auth::password;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{JwtDenylistEntry, User, UpdateUser};
use crate::state::AppState;

// Login throttle: two parallel counters — one per (lower-cased) email and
// one per peer IP. The rate-limited response triggers if EITHER counter
// exceeds its threshold, so neither dimension can be bypassed by rotating
// the other. The cheap, no-extra-deps defense; reverse-proxy / X-Forwarded-
// For parsing is a follow-up for prod deployments behind a proxy layer.
//
// Window: 60s rolling. Limits chosen so legitimate test suites (which login
// the bootstrap admin many times across spec files) don't trip the gate,
// while an attacker's cost is high (1800 guesses/hr per email or per IP).
const LOGIN_WINDOW: StdDuration = StdDuration::from_secs(60);
const LOGIN_MAX_PER_EMAIL: u32 = 30;
const LOGIN_MAX_PER_IP: u32 = 60;

#[derive(Clone, Copy)]
struct AttemptRecord {
    count: u32,
    first: Instant,
}

static LOGIN_ATTEMPTS_BY_EMAIL: Lazy<Mutex<HashMap<String, AttemptRecord>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));
static LOGIN_ATTEMPTS_BY_IP: Lazy<Mutex<HashMap<IpAddr, AttemptRecord>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

fn bump_and_check<K: std::cmp::Eq + std::hash::Hash + Clone>(
    map: &Mutex<HashMap<K, AttemptRecord>>,
    key: K,
    max: u32,
) -> Option<u64> {
    let mut m = map.lock().unwrap();
    let now = Instant::now();
    m.retain(|_, rec| now.duration_since(rec.first) < LOGIN_WINDOW);
    let rec = m.entry(key).or_insert(AttemptRecord {
        count: 0,
        first: now,
    });
    if now.duration_since(rec.first) >= LOGIN_WINDOW {
        rec.count = 0;
        rec.first = now;
    }
    rec.count += 1;
    if rec.count > max {
        let elapsed = now.duration_since(rec.first);
        return Some(LOGIN_WINDOW.saturating_sub(elapsed).as_secs().max(1));
    }
    None
}

/// Returns `Some(seconds_until_reset)` if the caller should be throttled —
/// either because too many attempts have come from this email or from this
/// IP within the rolling 60s window. The larger of the two retry-after
/// hints is returned so the client knows how long to back off.
fn check_login_throttle(email_norm: &str, ip: Option<IpAddr>) -> Option<u64> {
    let by_email = bump_and_check(
        &LOGIN_ATTEMPTS_BY_EMAIL,
        email_norm.to_string(),
        LOGIN_MAX_PER_EMAIL,
    );
    let by_ip = ip.and_then(|i| bump_and_check(&LOGIN_ATTEMPTS_BY_IP, i, LOGIN_MAX_PER_IP));
    match (by_email, by_ip) {
        (Some(a), Some(b)) => Some(a.max(b)),
        (Some(a), None) | (None, Some(a)) => Some(a),
        (None, None) => None,
    }
}

/// Test-only hook to wipe both throttle maps between cases.
#[cfg(test)]
pub fn _reset_login_throttle_for_tests() {
    LOGIN_ATTEMPTS_BY_EMAIL.lock().unwrap().clear();
    LOGIN_ATTEMPTS_BY_IP.lock().unwrap().clear();
}

/// Pull the originating client IP out of `X-Forwarded-For` (preferred) or
/// `X-Real-IP` (older Nginx default). Only the first comma-separated entry
/// in `X-Forwarded-For` is taken — that's the original client per the spec;
/// any other entries are intermediate proxies. Caller is responsible for
/// gating this on `config.trust_forwarded_for` so an exposed-direct binary
/// can't be spoofed.
fn forwarded_for_ip(headers: &HeaderMap) -> Option<IpAddr> {
    let raw = headers
        .get("x-forwarded-for")
        .or_else(|| headers.get("x-real-ip"))?
        .to_str()
        .ok()?;
    let first = raw.split(',').next()?.trim();
    // Strip an optional `[::1]:1234` wrapping or trailing `:port`.
    let cleaned = first
        .trim_start_matches('[')
        .split(']')
        .next()
        .unwrap_or(first);
    cleaned.parse::<IpAddr>().ok()
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/auth/login", post(login))
        .route("/auth/logout", post(logout))
        .route("/auth/change-password", post(change_password))
        .route("/auth/me", get(me).patch(update_me))
}

#[derive(Debug, Deserialize)]
pub struct LoginBody {
    pub email: String,
    pub password: String,
}

async fn login(
    State(state): State<AppState>,
    connect_info: Option<ConnectInfo<SocketAddr>>,
    headers: HeaderMap,
    Json(body): Json<LoginBody>,
) -> Result<axum::response::Response, ApiError> {
    let direct_ip = connect_info.map(|ConnectInfo(addr)| addr.ip());
    let peer_ip = if state.config.trust_forwarded_for {
        forwarded_for_ip(&headers).or(direct_ip)
    } else {
        direct_ip
    };
    let email_norm = body.email.trim().to_ascii_lowercase();
    if let Some(retry_after) = check_login_throttle(&email_norm, peer_ip) {
        let mut headers = HeaderMap::new();
        headers.insert(
            axum::http::header::RETRY_AFTER,
            HeaderValue::from_str(&retry_after.to_string()).unwrap(),
        );
        let body = Json(json!({
            "error": {
                "code": "rate_limited",
                "message": "Too many login attempts. Try again later.",
                "details": { "retry_after_seconds": retry_after }
            }
        }));
        return Ok((StatusCode::TOO_MANY_REQUESTS, headers, body).into_response());
    }
    let user = verify_credentials(state.db(), &body.email, &body.password).await?;
    let ttl_hours = 24;
    let token = crate::jwt::issue(
        &state,
        &user.id,
        &user.role,
        user.password_version,
        ttl_hours,
    )
    .map_err(|e| ApiError::internal(format!("token_issue:{e}")))?;
    let expires_at = (Utc::now() + Duration::hours(ttl_hours))
        .to_rfc3339_opts(chrono::SecondsFormat::Millis, true);

    audit::log(
        &state,
        Some(&user.id),
        "auth.login",
        "user",
        Some(&user.id),
        None,
        None,
        json!({}),
    )
    .await;

    Ok(Json(LoginResponse {
        token,
        expires_at,
        user: PublicUser::from_user(&user),
        must_change_password: user.must_change_password,
    })
    .into_response())
}

async fn logout(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<StatusCode, ApiError> {
    if let Some((jti, exp)) = crate::jwt::current_jti_and_exp(&state).await {
        let _ = JwtDenylistEntry::add(state.db(), &jti, &user.id, exp).await;
    }
    audit::log(
        &state,
        Some(&user.id),
        "auth.logout",
        "user",
        Some(&user.id),
        None,
        None,
        json!({}),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordBody {
    pub current: String,
    pub new: String,
}

async fn change_password(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<ChangePasswordBody>,
) -> Result<StatusCode, ApiError> {
    let row = User::get(state.db(), &user.id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let ok = password::verify(&body.current, &row.password_hash)
        .map_err(|_| ApiError::invalid_credentials())?;
    if !ok {
        return Err(ApiError::invalid_credentials());
    }
    if !valid_password(&body.new) {
        return Err(ApiError::with_status(
            StatusCode::UNPROCESSABLE_ENTITY,
            "validation_failed",
        ));
    }
    let new_hash = password::hash(&body.new)
        .map_err(|e| ApiError::internal(format!("hash:{e}")))?;
    User::set_password(state.db(), &user.id, &new_hash, false)
        .await
        .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "auth.password_changed",
        "user",
        Some(&user.id),
        None,
        None,
        json!({}),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn me(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<serde_json::Value>, ApiError> {
    let row = User::get(state.db(), &user.id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let mut payload = public_user_full(&row);
    if let Some(obj) = payload.as_object_mut() {
        obj.insert("roles".into(), serde_json::to_value(&user.roles).unwrap_or(json!([])));
        obj.insert(
            "permissions".into(),
            serde_json::to_value(&user.permissions).unwrap_or(json!([])),
        );
    }
    Ok(Json(payload))
}

#[derive(Debug, Deserialize)]
pub struct UpdateMeBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub theme: Option<String>,
}

async fn update_me(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<UpdateMeBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if let Some(t) = &body.theme {
        if !matches!(t.as_str(), "light" | "dark" | "system") {
            return Err(ApiError::with_status(
                StatusCode::UNPROCESSABLE_ENTITY,
                "validation_failed",
            ));
        }
    }
    let updated = User::update(
        state.db(),
        &user.id,
        UpdateUser {
            name: body.name,
            role: None,
            theme: body.theme,
        },
    )
    .await
    .map_err(ApiError::from)?
    .ok_or(ApiError::not_found())?;
    Ok(Json(json!({ "user": public_user_full(&updated) })))
}

fn public_user_full(u: &User) -> serde_json::Value {
    json!({
        "id": u.id,
        "email": u.email,
        "role": u.role,
        "is_active": u.is_active,
        "deactivated_at": u.deactivated_at,
        "must_change_password": u.must_change_password,
        "name": u.name,
        "theme": u.theme,
        "created_at": u.created_at,
        "last_login_at": u.last_login_at,
    })
}

fn valid_password(p: &str) -> bool {
    if p.len() < 12 {
        return false;
    }
    let has_letter = p.chars().any(|c| c.is_ascii_alphabetic());
    let has_digit = p.chars().any(|c| c.is_ascii_digit());
    has_letter && has_digit
}
