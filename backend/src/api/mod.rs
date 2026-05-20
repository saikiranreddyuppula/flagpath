//! HTTP API route modules. Each submodule exposes `pub fn routes() -> Router`
//! that is composed by the foundation's server.rs into the full `/api/v1`
//! router. Foundation owns auth/users; everything else is owned by this
//! agent.

pub mod analytics;
pub mod api_keys;
pub mod audit;
pub mod auth;
pub mod environments;
pub mod experiments;
pub mod flags;
pub mod governance;
pub mod openapi;
pub mod pending_changes;
pub mod project_roles;
pub mod projects;
pub mod roles;
pub mod scheduled_rollouts;
pub mod sdk;
pub mod sdk_stream;
pub mod segments;
pub mod teams;
pub mod users;
pub mod webhooks;
