//! Role model and CRUD. See docs/RBAC_SPEC.md.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{
    new_id, now_iso,
    user::{read_bool_pub, read_dt_pub},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Role {
    pub id: String,
    pub key: String,
    pub name: String,
    pub description: Option<String>,
    pub is_system: bool,
    /// JSON-decoded list of "resource:action" strings.
    pub permissions: Vec<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoleSummary {
    pub id: String,
    pub key: String,
    pub name: String,
}

impl From<&Role> for RoleSummary {
    fn from(r: &Role) -> Self {
        RoleSummary {
            id: r.id.clone(),
            key: r.key.clone(),
            name: r.name.clone(),
        }
    }
}

impl Role {
    fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        let perms_raw: String = row.try_get("permissions")?;
        let permissions: Vec<String> = serde_json::from_str(&perms_raw).unwrap_or_default();
        Ok(Role {
            id: row.try_get("id")?,
            key: row.try_get("key")?,
            name: row.try_get("name")?,
            description: row.try_get("description")?,
            is_system: read_bool_pub(row, "is_system")?,
            permissions,
            created_at: read_dt_pub(row, "created_at")?,
            updated_at: read_dt_pub(row, "updated_at")?,
        })
    }

    pub async fn list(db: &DbPool) -> Result<Vec<Role>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, key, name, description, is_system, permissions, created_at, updated_at \
             FROM roles ORDER BY is_system DESC, key ASC",
        )
        .fetch_all(&**db)
        .await?;
        rows.iter().map(Role::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<Role>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, key, name, description, is_system, permissions, created_at, updated_at \
             FROM roles WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Role::from_row).transpose()
    }

    pub async fn get_by_key(db: &DbPool, key: &str) -> Result<Option<Role>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, key, name, description, is_system, permissions, created_at, updated_at \
             FROM roles WHERE key = ?",
        )
        .bind(key)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(Role::from_row).transpose()
    }

    pub async fn create(
        db: &DbPool,
        key: &str,
        name: &str,
        description: Option<&str>,
        is_system: bool,
        permissions: &[String],
    ) -> Result<Role, sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        let perms_json = serde_json::to_string(permissions).unwrap_or_else(|_| "[]".into());
        sqlx::query(
            "INSERT INTO roles (id, key, name, description, is_system, permissions, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(key)
        .bind(name)
        .bind(description)
        .bind(if is_system { 1_i64 } else { 0_i64 })
        .bind(&perms_json)
        .bind(&now)
        .bind(&now)
        .execute(&**db)
        .await?;
        Role::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn update(
        db: &DbPool,
        id: &str,
        name: Option<&str>,
        description: Option<Option<&str>>,
        permissions: Option<&[String]>,
    ) -> Result<Option<Role>, sqlx::Error> {
        let existing = match Role::get(db, id).await? {
            Some(r) => r,
            None => return Ok(None),
        };
        let new_name = name.unwrap_or(&existing.name).to_string();
        let new_desc = match description {
            Some(d) => d.map(|s| s.to_string()),
            None => existing.description.clone(),
        };
        let new_perms = match permissions {
            Some(p) => p.to_vec(),
            None => existing.permissions.clone(),
        };
        let perms_json = serde_json::to_string(&new_perms).unwrap_or_else(|_| "[]".into());
        sqlx::query(
            "UPDATE roles SET name = ?, description = ?, permissions = ?, updated_at = ? WHERE id = ?",
        )
        .bind(&new_name)
        .bind(&new_desc)
        .bind(&perms_json)
        .bind(now_iso())
        .bind(id)
        .execute(&**db)
        .await?;
        Role::get(db, id).await
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM roles WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn member_count(db: &DbPool, id: &str) -> Result<i64, sqlx::Error> {
        let row = sqlx::query("SELECT COUNT(*) AS c FROM user_roles WHERE role_id = ?")
            .bind(id)
            .fetch_one(&**db)
            .await?;
        row.try_get::<i64, _>("c")
    }
}

/// Wildcard match: `*:*`, `<resource>:*`, `*:<action>`, exact match all return true.
pub fn matches(perm: &str, required: &str) -> bool {
    let (pr, pa) = match perm.split_once(':') {
        Some(t) => t,
        None => return false,
    };
    let (rr, ra) = match required.split_once(':') {
        Some(t) => t,
        None => return false,
    };
    let res_ok = pr == "*" || pr == rr;
    let act_ok = pa == "*" || pa == ra;
    res_ok && act_ok
}

pub fn any_matches(perms: &[String], required: &str) -> bool {
    perms.iter().any(|p| matches(p, required))
}
