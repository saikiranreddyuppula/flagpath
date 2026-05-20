pub mod api_key;
pub mod audit;
pub mod environment;
pub mod experiment;
pub mod exposure_sample;
pub mod flag;
pub mod flag_eval_stats;
pub mod flag_state;
pub mod jwt_denylist;
pub mod pending_change;
pub mod project;
pub mod project_role_binding;
pub mod role;
pub mod scheduled_rollout;
pub mod segment;
pub mod team;
pub mod user;
pub mod user_role;
pub mod webhook;

pub use api_key::*;
pub use audit::*;
pub use environment::*;
pub use experiment::*;
pub use exposure_sample::*;
pub use flag::*;
pub use flag_eval_stats::*;
pub use flag_state::*;
pub use jwt_denylist::*;
pub use pending_change::*;
pub use project::*;
pub use project_role_binding::ProjectRoleBinding;
pub use role::{any_matches as perm_any_matches, matches as perm_matches, Role, RoleSummary};
pub use scheduled_rollout::*;
pub use segment::*;
pub use team::{Team, TeamRoleBinding, TeamUser};
pub use user::*;
pub use user_role::UserRole;
pub use webhook::*;

#[inline]
pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

#[inline]
pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}
