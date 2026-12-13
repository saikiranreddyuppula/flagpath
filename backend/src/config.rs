//! Process-level configuration. All knobs are env-driven with sane defaults
//! per `docs/DECISIONS.md`. Constructed once at boot and shared via Arc.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
#[cfg(unix)]
use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::Path;

use anyhow::{ensure, Context};
use rand::RngCore;

#[derive(Debug, Clone)]
pub struct Config {
    pub bind_addr: String,
    pub database_url: String,
    pub jwt_secret: String,
    pub jwt_ttl_hours: i64,
    pub allowed_origins: Vec<String>,
    pub log_format: String,
    pub log_filter: String,
    pub dev: bool,
    pub vite_url: String,
    pub sdk_rate_limit_rps: u32,
    pub sdk_rate_limit_burst: u32,
    pub audit_retention_days: i64,
    /// When true, prefer the first hop in `X-Forwarded-For` (or `X-Real-IP`)
    /// as the peer IP for login throttling. Only enable this when the binary
    /// sits behind a reverse proxy that strips client-supplied versions of
    /// the header — otherwise an attacker can spoof their source address and
    /// dodge the per-IP rate limit.
    pub trust_forwarded_for: bool,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let bind_addr = std::env::var("BIND_ADDR").unwrap_or_else(|_| "0.0.0.0:8080".into());
        let database_url = std::env::var("DATABASE_URL")
            .unwrap_or_else(|_| "sqlite://flagpath.db?mode=rwc".into());
        let jwt_secret = resolve_jwt_secret()?;
        let jwt_ttl_hours: i64 = std::env::var("JWT_TTL_HOURS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(24);

        let allowed_origins = std::env::var("ALLOWED_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>();

        let log_format = std::env::var("LOG_FORMAT").unwrap_or_else(|_| "auto".into());
        let log_filter =
            std::env::var("RUST_LOG").unwrap_or_else(|_| "info,sqlx=warn,hyper=warn".into());

        let dev = parse_bool(&std::env::var("FLAGPATH_DEV").unwrap_or_default());
        let vite_url =
            std::env::var("FLAGPATH_VITE_URL").unwrap_or_else(|_| "http://127.0.0.1:5173".into());

        let sdk_rate_limit_rps: u32 = std::env::var("SDK_RATE_LIMIT_RPS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(1000);
        let sdk_rate_limit_burst: u32 = std::env::var("SDK_RATE_LIMIT_BURST")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(2000);

        let audit_retention_days: i64 = std::env::var("AUDIT_RETENTION_DAYS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);

        let trust_forwarded_for =
            parse_bool(&std::env::var("TRUST_FORWARDED_FOR").unwrap_or_default());

        Ok(Config {
            bind_addr,
            database_url,
            jwt_secret,
            jwt_ttl_hours,
            allowed_origins,
            log_format,
            log_filter,
            dev,
            vite_url,
            sdk_rate_limit_rps,
            sdk_rate_limit_burst,
            audit_retention_days,
            trust_forwarded_for,
        })
    }
}

fn parse_bool(v: &str) -> bool {
    matches!(
        v.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "yes" | "on"
    )
}

/// Publish a complete secret without replacing an existing file, even if
/// another writer creates the destination while we're writing.
pub(crate) fn write_new_secret(path: &Path, secret: &str) -> anyhow::Result<()> {
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let temp = dir.join(format!(".flagpath-{}.tmp", uuid::Uuid::new_v4()));
    let mut options = OpenOptions::new();
    options.read(true).write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut file = options.open(&temp)?;
    let publish = (|| -> io::Result<()> {
        #[cfg(unix)]
        if file.metadata()?.mode() & 0o777 != 0o600 {
            return Err(io::Error::other(
                "secret file requires owner read/write access",
            ));
        }
        file.write_all(secret.as_bytes())?;
        file.sync_all()?;
        // Unlike rename, a hard link cannot clobber the destination.
        fs::hard_link(&temp, path)
    })();
    drop(file);
    let cleanup = fs::remove_file(&temp);
    publish?;
    cleanup?;
    #[cfg(unix)]
    File::open(dir)?.sync_all()?;
    Ok(())
}

fn resolve_jwt_secret() -> anyhow::Result<String> {
    match std::env::var("JWT_SECRET") {
        Ok(s) if !s.is_empty() => {
            ensure!(!s.trim().is_empty(), "JWT_SECRET cannot be blank");
            return Ok(s);
        }
        Err(std::env::VarError::NotUnicode(_)) => anyhow::bail!("JWT_SECRET must be UTF-8"),
        _ => {}
    }
    let path = Path::new(".flagpath-jwt-secret");
    jwt_secret_file(path).with_context(|| format!("loading JWT secret at {}", path.display()))
}

fn jwt_secret_file(path: &Path) -> anyhow::Result<String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            ensure!(
                meta.is_file(),
                "JWT secret must be a regular file, not a symlink"
            );
            let mut file = File::open(path)?;
            #[cfg(unix)]
            let opened = file.metadata()?;
            #[cfg(unix)]
            {
                ensure!(
                    (opened.dev(), opened.ino()) == (meta.dev(), meta.ino()) && opened.nlink() == 1,
                    "JWT secret file changed or has multiple links"
                );
                ensure!(
                    opened.mode() & 0o022 == 0,
                    "JWT secret must not be group/world writable"
                );
            }
            let mut s = String::new();
            file.read_to_string(&mut s)?;
            ensure!(
                !s.trim().is_empty(),
                "JWT secret file is empty; restore it from backup"
            );
            // Older versions created this file with the process umask (often 0644).
            #[cfg(unix)]
            if opened.mode() & 0o077 != 0 {
                file.set_permissions(fs::Permissions::from_mode(0o600))
                    .context("restrict JWT secret permissions to 0600")?;
            }
            return Ok(s.trim().to_owned());
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.into()),
    }
    let mut buf = [0u8; 48];
    rand::thread_rng().fill_bytes(&mut buf);
    let secret = hex::encode(buf);
    write_new_secret(path, &secret)?;
    tracing::warn!(
        path = %path.display(),
        "JWT_SECRET unset — generated and persisted a new secret. Set JWT_SECRET in production."
    );
    Ok(secret)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) struct TestDir(pub std::path::PathBuf);

    impl TestDir {
        pub fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("flagpath-test-{}", uuid::Uuid::new_v4()));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn jwt_secret_is_private_and_stable_across_restarts() {
        let dir = TestDir::new();
        let path = dir.0.join(".flagpath-jwt-secret");
        let first = jwt_secret_file(&path).unwrap();
        assert_eq!(first.len(), 96);
        #[cfg(unix)]
        assert_eq!(fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        assert!(write_new_secret(&path, "replacement").is_err());
        assert!(jwt_secret_file(&path).unwrap() == first);
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 1);
    }

    #[test]
    fn jwt_secret_does_not_replace_invalid_files() {
        let dir = TestDir::new();
        let path = dir.0.join(".flagpath-jwt-secret");
        for bytes in [b" \n".as_slice(), &[0xff]] {
            fs::write(&path, bytes).unwrap();
            assert!(jwt_secret_file(&path).is_err());
            assert_eq!(fs::read(&path).unwrap(), bytes);
        }
        assert!(jwt_secret_file(&dir.0).is_err());
        assert!(jwt_secret_file(&dir.0.join("missing/secret")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn legacy_jwt_permissions_are_restricted_and_symlinks_are_rejected() {
        let dir = TestDir::new();
        let path = dir.0.join(".flagpath-jwt-secret");
        let link = dir.0.join("link");
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(jwt_secret_file(&link).is_err());
        assert!(!path.exists());
        fs::write(&path, "legacy\n").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o666)).unwrap();
        assert!(jwt_secret_file(&path).is_err());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(jwt_secret_file(&link).is_err());
        assert_eq!(jwt_secret_file(&path).unwrap(), "legacy");
        assert_eq!(fs::metadata(path).unwrap().mode() & 0o777, 0o600);
    }
}
