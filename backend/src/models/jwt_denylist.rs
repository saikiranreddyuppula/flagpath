use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::user::read_dt_pub;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JwtDenylistEntry {
    pub jti: String,
    pub user_id: String,
    pub expires_at: DateTime<Utc>,
}

impl JwtDenylistEntry {
    pub async fn add(
        db: &DbPool,
        jti: &str,
        user_id: &str,
        expires_at: DateTime<Utc>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO jwt_denylist (jti, user_id, expires_at) VALUES (?, ?, ?)",
        )
        .bind(jti)
        .bind(user_id)
        .bind(expires_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        .execute(&**db)
        .await?;
        Ok(())
    }

    pub async fn contains(db: &DbPool, jti: &str) -> Result<bool, sqlx::Error> {
        let row = sqlx::query("SELECT jti FROM jwt_denylist WHERE jti = ?")
            .bind(jti)
            .fetch_optional(&**db)
            .await?;
        Ok(row.is_some())
    }

    pub async fn purge_expired(db: &DbPool) -> Result<u64, sqlx::Error> {
        let now = chrono::Utc::now()
            .to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let res = sqlx::query("DELETE FROM jwt_denylist WHERE expires_at < ?")
            .bind(now)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected())
    }

    pub async fn get(db: &DbPool, jti: &str) -> Result<Option<JwtDenylistEntry>, sqlx::Error> {
        let row = sqlx::query("SELECT jti, user_id, expires_at FROM jwt_denylist WHERE jti = ?")
            .bind(jti)
            .fetch_optional(&**db)
            .await?;
        row.as_ref()
            .map(|r| {
                Ok(JwtDenylistEntry {
                    jti: r.try_get("jti")?,
                    user_id: r.try_get("user_id")?,
                    expires_at: read_dt_pub(r, "expires_at")?,
                })
            })
            .transpose()
    }
}
