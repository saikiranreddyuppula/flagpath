//! Login flow: verify password, issue JWT, return user payload.
//!
//! The actual JWT signing lives in `crate::jwt::issue` (Foundation-owned);
//! this module is the thin orchestration layer that the API handler calls.

use serde::Serialize;

use crate::auth::password;
use crate::db::DbPool;
use crate::error::ApiError;
use crate::models::User;

#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub token: String,
    pub expires_at: String,
    pub user: PublicUser,
    pub must_change_password: bool,
}

#[derive(Debug, Serialize)]
pub struct PublicUser {
    pub id: String,
    pub email: String,
    pub role: String,
    pub must_change_password: bool,
    pub name: Option<String>,
    pub theme: String,
}

impl PublicUser {
    pub fn from_user(u: &User) -> Self {
        PublicUser {
            id: u.id.clone(),
            email: u.email.clone(),
            role: u.role.clone(),
            must_change_password: u.must_change_password,
            name: u.name.clone(),
            theme: u.theme.clone(),
        }
    }
}

pub async fn verify_credentials(
    db: &DbPool,
    email: &str,
    plaintext: &str,
) -> Result<User, ApiError> {
    let user = match User::get_by_email(db, email).await.map_err(ApiError::from)? {
        Some(u) => u,
        None => return Err(ApiError::invalid_credentials()),
    };
    let ok = password::verify(plaintext, &user.password_hash)
        .map_err(|_| ApiError::invalid_credentials())?;
    if !ok {
        return Err(ApiError::invalid_credentials());
    }
    if !user.is_active {
        return Err(ApiError::user_inactive());
    }
    User::touch_last_login(db, &user.id)
        .await
        .map_err(ApiError::from)?;
    Ok(user)
}
