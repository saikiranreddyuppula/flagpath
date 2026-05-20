//! Authentication subsystem.
//!
//! Public surface:
//! - [`AuthUser`]: an axum extractor representing the JWT-authenticated caller.
//!   Foundation's JWT middleware inserts an [`AuthUser`] into the request
//!   extensions; this extractor pulls it out for handlers that opt in.
//! - [`bootstrap_admin_if_needed`]: idempotent bootstrap for the first-run
//!   admin user. Logs the random plaintext exactly once at INFO.
//! - [`password`] / [`login`] / [`api_key_lookup`]: domain helpers used by the
//!   API handlers.
//!
//! Foundation's JWT extractor is responsible for actually verifying the token,
//! checking the denylist, and bumping `password_version`. We just provide the
//! struct that lands in request extensions and the helper APIs.

pub mod api_key_lookup;
pub mod login;
pub mod password;

pub use api_key_lookup::{
    lookup_api_key, require_scope, ApiKeyContext as ApiKeyAuth, ApiKeyContext,
};

use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use serde::{Deserialize, Serialize};
use tracing::info;

use crate::db::DbPool;
use crate::error::ApiError;
use crate::models::{perm_any_matches, RoleSummary, User, UserRole};

/// Authenticated dashboard user, populated by the JWT middleware.
///
/// Handlers that need the caller's identity declare an `AuthUser` argument; the
/// extractor below pulls it from the request extensions where the JWT
/// middleware deposited it after verifying the token.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUser {
    pub id: String,
    pub email: String,
    pub role: String,
    pub password_version: i64,
    pub must_change_password: bool,
    pub is_active: bool,
    #[serde(default)]
    pub roles: Vec<RoleSummary>,
    #[serde(default)]
    pub permissions: Vec<String>,
}

impl AuthUser {
    pub fn from_user(u: &User) -> Self {
        AuthUser {
            id: u.id.clone(),
            email: u.email.clone(),
            role: u.role.clone(),
            password_version: u.password_version,
            must_change_password: u.must_change_password,
            is_active: u.is_active,
            roles: Vec::new(),
            permissions: Vec::new(),
        }
    }

    pub async fn from_user_with_roles(db: &DbPool, u: &User) -> Result<Self, sqlx::Error> {
        let roles = UserRole::roles_for_user(db, &u.id).await?;
        let mut permissions: Vec<String> = Vec::new();
        for r in &roles {
            for p in &r.permissions {
                if !permissions.contains(p) {
                    permissions.push(p.clone());
                }
            }
        }
        let role_summaries: Vec<RoleSummary> = roles.iter().map(RoleSummary::from).collect();
        Ok(AuthUser {
            id: u.id.clone(),
            email: u.email.clone(),
            role: u.role.clone(),
            password_version: u.password_version,
            must_change_password: u.must_change_password,
            is_active: u.is_active,
            roles: role_summaries,
            permissions,
        })
    }

    pub fn require_admin(&self) -> Result<(), ApiError> {
        if self.role == "admin"
            || self.roles.iter().any(|r| r.key == "admin")
            || perm_any_matches(&self.permissions, "user:update")
                && perm_any_matches(&self.permissions, "role:update")
        {
            Ok(())
        } else {
            Err(ApiError::forbidden())
        }
    }

    /// True if any granted permission matches `<resource>:<action>` (with wildcards).
    pub fn has_permission(&self, required: &str) -> bool {
        perm_any_matches(&self.permissions, required)
    }

    pub fn require_permission(&self, required: &str) -> Result<(), ApiError> {
        if self.has_permission(required) {
            Ok(())
        } else {
            Err(ApiError::forbidden_permission(required, &self.permissions))
        }
    }

    /// Project-scoped permission check. Returns true when:
    /// 1. The user has the global permission, or
    /// 2. A `project_role_binding` grants it on the given project, or
    /// 3. A `team_role_binding` on a team they belong to grants it on the
    ///    given project.
    pub async fn has_permission_in_project(
        &self,
        db: &DbPool,
        perm: &str,
        project_id: &str,
    ) -> bool {
        if self.has_permission(perm) {
            return true;
        }
        let mut all: Vec<String> = Vec::new();
        if let Ok(roles) = crate::models::ProjectRoleBinding::roles_for_user_project(
            db, &self.id, project_id,
        )
        .await
        {
            for r in &roles {
                for p in &r.permissions {
                    if !all.contains(p) {
                        all.push(p.clone());
                    }
                }
            }
        }
        if let Ok(roles) = crate::models::TeamRoleBinding::roles_for_user_project(
            db, &self.id, project_id,
        )
        .await
        {
            for r in &roles {
                for p in &r.permissions {
                    if !all.contains(p) {
                        all.push(p.clone());
                    }
                }
            }
        }
        perm_any_matches(&all, perm)
    }

    pub async fn require_permission_in_project(
        &self,
        db: &DbPool,
        perm: &str,
        project_id: &str,
    ) -> Result<(), ApiError> {
        if self.has_permission_in_project(db, perm, project_id).await {
            Ok(())
        } else {
            Err(ApiError::forbidden_permission(perm, &self.permissions))
        }
    }
}

#[axum::async_trait]
impl<S> FromRequestParts<S> for AuthUser
where
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        parts
            .extensions
            .get::<AuthUser>()
            .cloned()
            .ok_or_else(ApiError::unauthenticated)
    }
}

/// Bootstrap the first admin user on a fresh DB.
///
/// Called once on server startup. If there is any existing user, this is a
/// no-op. Otherwise it generates a 16-char random password, hashes it, and
/// inserts the bootstrap admin (`admin@flagstone.local`) with
/// `must_change_password = true`. The plaintext password is logged at INFO
/// exactly once — the operator must capture it from the logs and use it on
/// first login. Also seeds the three system roles (`admin`/`editor`/`viewer`)
/// and assigns the bootstrap admin to the `admin` role.
pub async fn bootstrap_admin_if_needed(db: &DbPool) -> anyhow::Result<()> {
    // Always seed system roles first (idempotent).
    crate::tasks::seed_system_roles(db).await?;

    let count = User::count(db).await?;
    if count > 0 {
        // Existing users may need backwards-compat role assignment.
        crate::tasks::backfill_user_roles(db).await?;
        return Ok(());
    }

    let plaintext = password::random_password(16);
    let hash = password::hash(&plaintext)
        .map_err(|e| anyhow::anyhow!("argon2 hash failed: {e}"))?;

    let new_user = User::create(
        db,
        crate::models::CreateUser {
            email: "admin@flagstone.local".into(),
            role: "admin".into(),
            initial_password_hash: hash,
            must_change_password: true,
            name: Some("admin".into()),
        },
    )
    .await?;

    // Attach the bootstrap admin to the freshly-seeded `admin` role.
    if let Some(admin_role) = crate::models::Role::get_by_key(db, "admin").await? {
        crate::models::UserRole::assign(db, &new_user.id, &admin_role.id).await?;
    }

    info!("Bootstrap admin password: {plaintext}");
    info!(
        "Username: admin@flagstone.local — change the password immediately on first login.",
    );
    Ok(())
}
