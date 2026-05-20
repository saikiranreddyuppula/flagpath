// TODO(v2): Project-scoped roles. For MVP, `role` is global flat: 'admin' | 'member'.
// See docs/DECISIONS.md "Roles & permissions".

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::db::DbPool;
use crate::models::{new_id, now_iso};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct User {
    pub id: String,
    pub email: String,
    #[serde(skip_serializing)]
    pub password_hash: String,
    #[serde(skip_serializing)]
    pub password_version: i64,
    pub must_change_password: bool,
    pub name: Option<String>,
    pub theme: String,
    pub role: String,
    pub is_active: bool,
    pub deactivated_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub last_login_at: Option<DateTime<Utc>>,
}

impl User {
    fn from_row(row: &sqlx::any::AnyRow) -> Result<Self, sqlx::Error> {
        Ok(User {
            id: row.try_get("id")?,
            email: row.try_get("email")?,
            password_hash: row.try_get("password_hash")?,
            password_version: row.try_get::<i64, _>("password_version")?,
            must_change_password: read_bool(row, "must_change_password")?,
            name: row.try_get("name")?,
            theme: row.try_get("theme")?,
            role: row.try_get("role")?,
            is_active: read_bool(row, "is_active").unwrap_or(true),
            deactivated_at: read_opt_dt(row, "deactivated_at").unwrap_or(None),
            created_at: read_dt(row, "created_at")?,
            last_login_at: read_opt_dt(row, "last_login_at")?,
        })
    }
}

fn read_bool(row: &sqlx::any::AnyRow, col: &str) -> Result<bool, sqlx::Error> {
    if let Ok(b) = row.try_get::<bool, _>(col) {
        return Ok(b);
    }
    let n: i64 = row.try_get(col)?;
    Ok(n != 0)
}

fn read_dt(row: &sqlx::any::AnyRow, col: &str) -> Result<DateTime<Utc>, sqlx::Error> {
    let s: String = row.try_get(col)?;
    parse_dt(&s).map_err(|e| sqlx::Error::ColumnDecode {
        index: col.into(),
        source: Box::new(DtParseError(e.to_string())),
    })
}

fn read_opt_dt(
    row: &sqlx::any::AnyRow,
    col: &str,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    let o: Option<String> = row.try_get(col)?;
    match o {
        None => Ok(None),
        Some(s) => parse_dt(&s).map(Some).map_err(|e| sqlx::Error::ColumnDecode {
            index: col.into(),
            source: Box::new(DtParseError(e.to_string())),
        }),
    }
}

#[derive(Debug)]
struct DtParseError(String);
impl std::fmt::Display for DtParseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}
impl std::error::Error for DtParseError {}

fn parse_dt(s: &str) -> Result<DateTime<Utc>, String> {
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(s) {
        return Ok(dt.with_timezone(&Utc));
    }
    if let Ok(dt) =
        chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S%.f")
    {
        return Ok(DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc));
    }
    if let Ok(dt) = chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S") {
        return Ok(DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc));
    }
    Err(format!("invalid timestamp: {s}"))
}

pub(crate) fn read_bool_pub(row: &sqlx::any::AnyRow, col: &str) -> Result<bool, sqlx::Error> {
    read_bool(row, col)
}
pub(crate) fn read_dt_pub(row: &sqlx::any::AnyRow, col: &str) -> Result<DateTime<Utc>, sqlx::Error> {
    read_dt(row, col)
}
pub(crate) fn read_opt_dt_pub(
    row: &sqlx::any::AnyRow,
    col: &str,
) -> Result<Option<DateTime<Utc>>, sqlx::Error> {
    read_opt_dt(row, col)
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateUser {
    pub email: String,
    pub role: String,
    pub initial_password_hash: String,
    pub must_change_password: bool,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct UpdateUser {
    pub name: Option<String>,
    pub role: Option<String>,
    pub theme: Option<String>,
}

impl User {
    pub async fn count(db: &DbPool) -> Result<i64, sqlx::Error> {
        let row = sqlx::query("SELECT COUNT(*) AS c FROM users")
            .fetch_one(&**db)
            .await?;
        row.try_get::<i64, _>("c")
    }

    pub async fn admin_count(db: &DbPool) -> Result<i64, sqlx::Error> {
        let row = sqlx::query("SELECT COUNT(*) AS c FROM users WHERE role = ?")
            .bind("admin")
            .fetch_one(&**db)
            .await?;
        row.try_get::<i64, _>("c")
    }

    pub async fn list(db: &DbPool, limit: i64) -> Result<Vec<User>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT id, email, password_hash, password_version, must_change_password, \
             name, theme, role, is_active, deactivated_at, created_at, last_login_at \
             FROM users ORDER BY created_at ASC LIMIT ?",
        )
        .bind(limit)
        .fetch_all(&**db)
        .await?;
        rows.iter().map(User::from_row).collect()
    }

    pub async fn get(db: &DbPool, id: &str) -> Result<Option<User>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, email, password_hash, password_version, must_change_password, \
             name, theme, role, is_active, deactivated_at, created_at, last_login_at \
             FROM users WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(User::from_row).transpose()
    }

    pub async fn get_by_email(db: &DbPool, email: &str) -> Result<Option<User>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT id, email, password_hash, password_version, must_change_password, \
             name, theme, role, is_active, deactivated_at, created_at, last_login_at \
             FROM users WHERE email = ?",
        )
        .bind(email)
        .fetch_optional(&**db)
        .await?;
        row.as_ref().map(User::from_row).transpose()
    }

    pub async fn create(db: &DbPool, c: CreateUser) -> Result<User, sqlx::Error> {
        let id = new_id();
        let now = now_iso();
        sqlx::query(
            "INSERT INTO users \
             (id, email, password_hash, password_version, must_change_password, \
              name, theme, role, created_at, last_login_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
        )
        .bind(&id)
        .bind(&c.email)
        .bind(&c.initial_password_hash)
        .bind(0_i64)
        .bind(if c.must_change_password { 1_i64 } else { 0_i64 })
        .bind(&c.name)
        .bind("system")
        .bind(&c.role)
        .bind(&now)
        .execute(&**db)
        .await?;

        User::get(db, &id).await?.ok_or(sqlx::Error::RowNotFound)
    }

    pub async fn update(
        db: &DbPool,
        id: &str,
        u: UpdateUser,
    ) -> Result<Option<User>, sqlx::Error> {
        let existing = match User::get(db, id).await? {
            Some(u) => u,
            None => return Ok(None),
        };
        let name = u.name.or(existing.name);
        let role = u.role.unwrap_or(existing.role);
        let theme = u.theme.unwrap_or(existing.theme);
        sqlx::query("UPDATE users SET name = ?, role = ?, theme = ? WHERE id = ?")
            .bind(&name)
            .bind(&role)
            .bind(&theme)
            .bind(id)
            .execute(&**db)
            .await?;
        User::get(db, id).await
    }

    pub async fn delete(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query("DELETE FROM users WHERE id = ?")
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn touch_last_login(db: &DbPool, id: &str) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE users SET last_login_at = ? WHERE id = ?")
            .bind(now_iso())
            .bind(id)
            .execute(&**db)
            .await?;
        Ok(())
    }

    pub async fn set_password(
        db: &DbPool,
        id: &str,
        new_hash: &str,
        must_change_password: bool,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE users SET password_hash = ?, password_version = password_version + 1, \
             must_change_password = ? WHERE id = ?",
        )
        .bind(new_hash)
        .bind(if must_change_password { 1_i64 } else { 0_i64 })
        .bind(id)
        .execute(&**db)
        .await?;
        Ok(())
    }

    pub async fn set_active(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "UPDATE users SET is_active = 1, deactivated_at = NULL WHERE id = ?",
        )
        .bind(id)
        .execute(&**db)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    pub async fn set_inactive(db: &DbPool, id: &str) -> Result<bool, sqlx::Error> {
        let res = sqlx::query(
            "UPDATE users SET is_active = 0, deactivated_at = ? WHERE id = ?",
        )
        .bind(now_iso())
        .bind(id)
        .execute(&**db)
        .await?;
        Ok(res.rows_affected() > 0)
    }
}
