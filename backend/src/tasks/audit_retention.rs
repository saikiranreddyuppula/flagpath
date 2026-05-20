//! Once per day at 03:00 UTC, prune `audit_log` rows older than the
//! configured retention. Disabled when `AUDIT_RETENTION_DAYS` is unset or
//! zero (the default per DECISIONS.md = forever).

use std::time::Duration;

use chrono::{Timelike, Utc};

use crate::state::AppState;

pub async fn run(state: AppState) {
    loop {
        let sleep_for = duration_until_next_3am();
        tokio::time::sleep(sleep_for).await;
        if let Err(e) = run_once(&state).await {
            tracing::error!(error = %e, "audit retention sweep failed");
        }
    }
}

fn duration_until_next_3am() -> Duration {
    let now = Utc::now();
    let mut next = now
        .date_naive()
        .and_hms_opt(3, 0, 0)
        .expect("3am exists")
        .and_utc();
    if next <= now {
        next += chrono::Duration::days(1);
    }
    let delta = next - now;
    Duration::from_secs(delta.num_seconds().max(60) as u64)
}

pub async fn run_once(state: &AppState) -> anyhow::Result<()> {
    let days: i64 = std::env::var("AUDIT_RETENTION_DAYS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    if days <= 0 {
        return Ok(());
    }
    let cutoff = Utc::now() - chrono::Duration::days(days);
    let cutoff_str = cutoff.to_rfc3339();
    let res = sqlx::query("DELETE FROM audit_log WHERE created_at < ?")
        .bind(&cutoff_str)
        .execute(&**state.db())
        .await?;
    tracing::info!(
        deleted = res.rows_affected(),
        cutoff = %cutoff_str,
        "audit retention sweep complete"
    );
    Ok(())
}

#[allow(dead_code)]
fn _hour_check() -> u32 {
    Utc::now().hour()
}
