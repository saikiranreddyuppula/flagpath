use std::ops::Deref;
use std::path::Path;

use sqlx::any::{AnyPoolOptions, install_default_drivers};
use sqlx::AnyPool;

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
            anyhow::bail!("unsupported DATABASE_URL scheme: {url}")
        }
    }

    fn migrations_dir(self) -> &'static str {
        match self {
            Driver::Sqlite => "backend/migrations/sqlite",
            Driver::Postgres => "backend/migrations/postgres",
            Driver::Mysql => "backend/migrations/mysql",
        }
    }
}

#[derive(Debug, Clone)]
pub struct DbPool {
    pool: AnyPool,
    pub kind: Driver,
}

impl DbPool {
    pub fn inner(&self) -> &AnyPool {
        &self.pool
    }
}

impl Deref for DbPool {
    type Target = AnyPool;
    fn deref(&self) -> &Self::Target {
        &self.pool
    }
}

pub async fn connect(url: &str) -> anyhow::Result<DbPool> {
    let kind = Driver::from_url(url)?;
    install_default_drivers();

    if matches!(kind, Driver::Sqlite) {
        ensure_sqlite_file(url)?;
    }

    let pool = AnyPoolOptions::new()
        .max_connections(10)
        .connect(url)
        .await?;
    Ok(DbPool { pool, kind })
}

pub async fn migrate(db: &DbPool) -> anyhow::Result<()> {
    let dir = db.kind.migrations_dir();
    let path = resolve_migrations_path(dir)?;
    let migrator = sqlx::migrate::Migrator::new(path).await?;
    migrator.run(&db.pool).await?;
    Ok(())
}

fn resolve_migrations_path(rel: &str) -> anyhow::Result<std::path::PathBuf> {
    let candidates = [
        std::path::PathBuf::from(rel),
        std::path::PathBuf::from(rel.trim_start_matches("backend/")),
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join(rel.trim_start_matches("backend/")),
    ];
    for c in &candidates {
        if c.exists() {
            return Ok(c.clone());
        }
    }
    anyhow::bail!(
        "could not locate migrations directory for `{}` (cwd: {})",
        rel,
        std::env::current_dir()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|_| "?".into()),
    )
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
