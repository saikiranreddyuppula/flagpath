//! Flagstone backend library crate.
//!
//! `main.rs` is a thin shell over this library; the bulk of behaviour lives
//! here so the crate is testable end-to-end.

pub mod api;
pub mod api_key;
pub mod audit;
pub mod auth;
pub mod config;
pub mod db;
pub mod dev_proxy;
pub mod embed;
pub mod error;
pub mod evaluator;
pub mod jwt;
pub mod middleware;
pub mod models;
pub mod notify;
pub mod server;
pub mod state;
pub mod tasks;
pub mod telemetry;
pub mod webhooks_emit;

pub use config::Config;
pub use error::{ApiError, Result};
pub use state::AppState;
