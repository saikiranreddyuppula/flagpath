use std::path::Path;

use sqlx::any::{install_default_drivers, AnyPoolOptions};
use sqlx::mysql::MySqlPoolOptions;
use sqlx::{AnyPool, MySqlPool};

mod query;
pub use query::DbRow;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Driver {
    Sqlite,
    Postgres,
    Mysql,
}

impl Driver {
    fn from_url(url: &str) -> anyhow::Result<Self> {
        if url.starts_with("sqlite") {
            Ok(Driver::Sqlite)
        } else if url.starts_with("postgres") {
            Ok(Driver::Postgres)
        } else if url.starts_with("mysql") {
            Ok(Driver::Mysql)
        } else {
            anyhow::bail!("unsupported DATABASE_URL scheme")
        }
    }

    fn migrations(self) -> &'static sqlx::migrate::Migrator {
        static SQLITE: sqlx::migrate::Migrator = sqlx::migrate!("./migrations/sqlite");
        static POSTGRES: sqlx::migrate::Migrator = sqlx::migrate!("./migrations/postgres");
        static MYSQL: sqlx::migrate::Migrator = sqlx::migrate!("./migrations/mysql");
        match self {
            Driver::Sqlite => &SQLITE,
            Driver::Postgres => &POSTGRES,
            Driver::Mysql => &MYSQL,
        }
    }
}

#[derive(Debug, Clone)]
pub struct DbPool {
    pool: Pool,
    pub kind: Driver,
}

// SQLx Any cannot decode MySQL TINYINT(1) and treats TEXT as binary.
#[derive(Debug, Clone)]
enum Pool {
    Any(AnyPool),
    Mysql(MySqlPool),
}

impl DbPool {
    pub async fn close(&self) {
        match &self.pool {
            Pool::Any(pool) => pool.close().await,
            Pool::Mysql(pool) => pool.close().await,
        }
    }
}

pub async fn connect(url: &str) -> anyhow::Result<DbPool> {
    let kind = Driver::from_url(url)?;
    install_default_drivers();

    if matches!(kind, Driver::Sqlite) {
        ensure_sqlite_file(url)?;
    }

    let pool = match kind {
        Driver::Mysql => Pool::Mysql(
            MySqlPoolOptions::new()
                .max_connections(10)
                .connect(url)
                .await?,
        ),
        _ => Pool::Any(
            AnyPoolOptions::new()
                .max_connections(10)
                .connect(url)
                .await?,
        ),
    };
    Ok(DbPool { pool, kind })
}

pub async fn migrate(db: &DbPool) -> anyhow::Result<()> {
    let migrations = db.kind.migrations();
    match &db.pool {
        Pool::Any(pool) => migrations.run(pool).await?,
        Pool::Mysql(pool) => migrations.run(pool).await?,
    }
    Ok(())
}

fn ensure_sqlite_file(url: &str) -> anyhow::Result<()> {
    // Strip `sqlite://` prefix and any query string to get a filesystem path.
    let without_scheme = url
        .trim_start_matches("sqlite://")
        .trim_start_matches("sqlite:");
    let path_part = without_scheme.split('?').next().unwrap_or(without_scheme);
    if path_part.is_empty() || path_part == ":memory:" {
        return Ok(());
    }
    let path = Path::new(path_part);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            std::fs::create_dir_all(parent)?;
        }
    }
    if !path.exists() {
        std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(false)
            .open(path)?;
    }
    Ok(())
}
