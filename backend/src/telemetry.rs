//! `tracing_subscriber` setup. Installed once at boot from `main.rs`.

use tracing_subscriber::{fmt, prelude::*, EnvFilter};

pub fn init(filter: &str, log_format: &str, dev: bool) {
    let env_filter = EnvFilter::try_new(filter).unwrap_or_else(|_| EnvFilter::new("info"));

    let json_mode = match log_format {
        "json" => true,
        "text" | "pretty" | "ansi" => false,
        // "auto" or anything else: JSON in prod, ANSI in dev.
        _ => !dev,
    };

    if json_mode {
        let layer = fmt::layer().json().with_target(true).with_current_span(false);
        let _ = tracing_subscriber::registry()
            .with(env_filter)
            .with(layer)
            .try_init();
    } else {
        let layer = fmt::layer().with_target(true).with_ansi(dev);
        let _ = tracing_subscriber::registry()
            .with(env_filter)
            .with(layer)
            .try_init();
    }
}
