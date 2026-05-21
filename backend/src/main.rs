use std::sync::Arc;

use anyhow::Context;
use tokio::net::TcpListener;
use tokio::signal;
use tokio::sync::mpsc;

use flagpath::middleware::rate_limit;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cfg = Arc::new(flagpath::config::Config::from_env()?);

    flagpath::telemetry::init(&cfg.log_filter, &cfg.log_format, cfg.dev);

    let pool = flagpath::db::connect(&cfg.database_url)
        .await
        .with_context(|| format!("connecting to database {}", cfg.database_url))?;
    flagpath::db::migrate(&pool).await.context("running migrations")?;

    flagpath::auth::bootstrap_admin_if_needed(&pool)
        .await
        .context("bootstrapping admin user")?;

    let jwt_keys = Arc::new(flagpath::jwt::build(&cfg.jwt_secret));
    let evaluator = Arc::new(flagpath::evaluator::Evaluator);
    let (webhook_tx, webhook_rx) = mpsc::channel(1024);
    let limiter = Some(rate_limit::build_limiter(
        cfg.sdk_rate_limit_rps,
        cfg.sdk_rate_limit_burst,
    ));

    let state = flagpath::state::AppState::new(
        pool,
        cfg.clone(),
        jwt_keys,
        evaluator,
        webhook_tx,
        webhook_rx,
        limiter,
    );

    let app = flagpath::server::app(state.clone())?;
    flagpath::tasks::spawn_all(state.clone());

    let listener = TcpListener::bind(&cfg.bind_addr)
        .await
        .with_context(|| format!("binding {}", cfg.bind_addr))?;
    let local_addr = listener.local_addr()?;

    print_banner(&cfg, &local_addr);

    // `into_make_service_with_connect_info` exposes the peer SocketAddr as a
    // request extension, which the login handler reads for IP-scoped rate
    // limiting. Reverse-proxy setups should layer this with X-Forwarded-For
    // parsing later (out of MVP scope).
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .context("axum server")?;
    Ok(())
}

fn print_banner(cfg: &flagpath::config::Config, addr: &std::net::SocketAddr) {
    let mode = if cfg.dev { "dev (proxy)" } else { "prod (embed)" };
    tracing::info!(
        addr = %addr,
        mode = mode,
        database = %cfg.database_url,
        "Flagpath listening"
    );
    println!(
        "Flagpath listening on http://{addr}/  (mode: {mode}, db: {})",
        cfg.database_url
    );
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut s) =
            signal::unix::signal(signal::unix::SignalKind::terminate())
        {
            s.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("shutdown signal received");
}
