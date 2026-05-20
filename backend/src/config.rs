//! Process-level configuration. All knobs are env-driven with sane defaults
//! per `docs/DECISIONS.md`. Constructed once at boot and shared via Arc.

use std::path::Path;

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
            .unwrap_or_else(|_| "sqlite://flagstone.db?mode=rwc".into());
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
        let log_filter = std::env::var("RUST_LOG")
            .unwrap_or_else(|_| "info,sqlx=warn,hyper=warn".into());

        let dev = parse_bool(&std::env::var("FLAGSTONE_DEV").unwrap_or_default());
        let vite_url =
            std::env::var("FLAGSTONE_VITE_URL").unwrap_or_else(|_| "http://127.0.0.1:5173".into());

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

/// JWT secret resolution: env var first, else read/create `.flagstone-jwt-secret`
/// in the current working directory. Per DECISIONS.md, log a WARN once when we
/// auto-generate so operators understand the implication for multi-node deploys.
fn resolve_jwt_secret() -> anyhow::Result<String> {
    if let Ok(s) = std::env::var("JWT_SECRET") {
        if !s.is_empty() {
            return Ok(s);
        }
    }
    let path = Path::new(".flagstone-jwt-secret");
    if path.exists() {
        let s = std::fs::read_to_string(path)?;
        let trimmed = s.trim().to_string();
        if !trimmed.is_empty() {
            return Ok(trimmed);
        }
    }
    let mut buf = [0u8; 48];
    rand::thread_rng().fill_bytes(&mut buf);
    let secret = hex::encode(buf);
    std::fs::write(path, &secret)?;
    tracing::warn!(
        path = %path.display(),
        "JWT_SECRET unset — generated and persisted a new secret. Set JWT_SECRET in production."
    );
    Ok(secret)
}
