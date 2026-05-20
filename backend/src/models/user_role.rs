//! User-role junction table CRUD.

use sqlx::Row;

use crate::db::DbPool;
use crate::models::role::Role;

pub struct UserRole;

impl UserRole {
    pub async fn assign(db: &DbPool, user_id: &str, role_id: &str) -> Result<(), sqlx::Error> {
        // Idempotent insert (cross-driver: try insert, ignore conflict).
        let res = sqlx::query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)")
            .bind(user_id)
            .bind(role_id)
            .execute(&**db)
            .await;
        match res {
            Ok(_) => Ok(()),
            Err(e) => {
                // Some backends (postgres) raise UniqueViolation; treat as success.
                let s = e.to_string().to_ascii_lowercase();
                if s.contains("unique") || s.contains("duplicate") {
                    return Ok(());
                }
                Err(e)
            }
        }
    }

    pub async fn unassign(db: &DbPool, user_id: &str, role_id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM user_roles WHERE user_id = ? AND role_id = ?")
            .bind(user_id)
            .bind(role_id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn roles_for_user(db: &DbPool, user_id: &str) -> Result<Vec<Role>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT r.id, r.key, r.name, r.description, r.is_system, r.permissions, \
             r.created_at, r.updated_at \
             FROM roles r JOIN user_roles ur ON ur.role_id = r.id \
             WHERE ur.user_id = ? ORDER BY r.is_system DESC, r.key ASC",
        )
        .bind(user_id)
        .fetch_all(&**db)
        .await?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            let perms_raw: String = row.try_get("permissions")?;
            let permissions: Vec<String> =
                serde_json::from_str(&perms_raw).unwrap_or_default();
            out.push(Role {
                id: row.try_get("id")?,
                key: row.try_get("key")?,
                name: row.try_get("name")?,
                description: row.try_get("description")?,
                is_system: crate::models::user::read_bool_pub(&row, "is_system")?,
                permissions,
                created_at: crate::models::user::read_dt_pub(&row, "created_at")?,
                updated_at: crate::models::user::read_dt_pub(&row, "updated_at")?,
            });
        }
        Ok(out)
    }

    pub async fn flattened_permissions(
        db: &DbPool,
        user_id: &str,
    ) -> Result<Vec<String>, sqlx::Error> {
        let roles = UserRole::roles_for_user(db, user_id).await?;
        let mut all: Vec<String> = Vec::new();
        for r in &roles {
            for p in &r.permissions {
                if !all.contains(p) {
                    all.push(p.clone());
                }
            }
        }
        Ok(all)
    }

    pub async fn user_count_for_role(db: &DbPool, role_id: &str) -> Result<i64, sqlx::Error> {
        let row = sqlx::query("SELECT COUNT(*) AS c FROM user_roles WHERE role_id = ?")
            .bind(role_id)
            .fetch_one(&**db)
            .await?;
        row.try_get::<i64, _>("c")
    }
}
