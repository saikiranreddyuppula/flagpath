//! Background task supervisor. Foundation's `main.rs` calls
//! `spawn_all(state.clone())` after building the router. Each subtask is its
//! own `tokio::spawn` and runs forever; failures are logged and the loop
//! continues.

pub mod audit_retention;
pub mod auto_graduate;
pub mod scheduled_rollouts;
pub mod stale_flag_detection;
pub mod webhook_dispatcher;

use sqlx::Row;

use crate::db::DbPool;
use crate::models::{Role, UserRole};
use crate::state::AppState;

/// Spawn every long-lived background task. Foundation calls this after the
/// HTTP server is ready. Foundation also seeds the default project on first
/// boot via `seed_defaults`.
pub fn spawn_all(state: AppState) {
    tokio::spawn(seed_defaults(state.clone()));
    tokio::spawn(scheduled_rollouts::run(state.clone()));
    tokio::spawn(audit_retention::run(state.clone()));
    tokio::spawn(auto_graduate::run(state.clone()));
    tokio::spawn(stale_flag_detection::run(state.clone()));
    if let Some(rx) = state.take_webhook_rx() {
        tokio::spawn(webhook_dispatcher::run(state.clone(), rx));
    }
}

/// Idempotent: insert the three system roles (`admin`/`editor`/`viewer`) if
/// they do not already exist. Called from `bootstrap_admin_if_needed` so the
/// roles are present before any user lands.
pub async fn seed_system_roles(db: &DbPool) -> anyhow::Result<()> {
    let defs: &[(&str, &str, &str, &[&str])] = &[
        (
            "admin",
            "Admin",
            "Full access to every resource",
            &["*:*"],
        ),
        (
            "editor",
            "Editor",
            "Day-to-day flag, segment and environment management",
            &[
                "flag:*",
                "segment:*",
                "environment:*",
                "audit:read",
                "webhook:read",
                "pending_change:*",
                "scheduled_rollout:*",
                "project:read",
                "api_key:read",
                "user:read",
                "role:read",
            ],
        ),
        ("viewer", "Viewer", "Read-only access", &["*:read"]),
    ];

    for (key, name, desc, perms) in defs {
        if Role::get_by_key(db, key).await?.is_none() {
            let perms_owned: Vec<String> = perms.iter().map(|s| s.to_string()).collect();
            Role::create(db, key, name, Some(*desc), true, &perms_owned).await?;
        }
    }
    Ok(())
}

/// Idempotent: assign legacy users (no role memberships) to a system role
/// based on `users.role`. `admin` -> `admin`, anything else -> `editor`.
pub async fn backfill_user_roles(db: &DbPool) -> anyhow::Result<()> {
    let admin_role = Role::get_by_key(db, "admin").await?;
    let editor_role = Role::get_by_key(db, "editor").await?;

    let rows = sqlx::query(
        "SELECT u.id AS id, u.role AS role FROM users u \
         WHERE NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)",
    )
    .fetch_all(&**db)
    .await?;

    for row in rows {
        let user_id: String = row.try_get("id")?;
        let user_role: String = row.try_get("role")?;
        let target = if user_role == "admin" {
            admin_role.as_ref()
        } else {
            editor_role.as_ref()
        };
        if let Some(r) = target {
            UserRole::assign(db, &user_id, &r.id).await?;
        }
    }
    Ok(())
}

/// Idempotent default-project bootstrap (CONTEXT.md §"Auth bootstrap" + S-PRJ-1).
/// Creates `default` project + `dev/staging/prod` envs if no projects exist.
pub async fn seed_defaults(state: AppState) {
    use sqlx::Row;
    let row = sqlx::query("SELECT COUNT(*) AS c FROM projects")
        .fetch_one(&**state.db())
        .await;
    let count: i64 = match row {
        Ok(r) => r.try_get("c").unwrap_or(0),
        Err(e) => {
            tracing::error!(error = %e, "seed_defaults: count query failed");
            return;
        }
    };
    if count > 0 {
        return;
    }
    let id = crate::models::new_id();
    let now = crate::models::now_iso();
    let res = sqlx::query(
        "INSERT INTO projects (id, key, name, description, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind("default")
    .bind("Default")
    .bind(Option::<String>::None)
    .bind(&now)
    .execute(&**state.db())
    .await;
    if let Err(e) = res {
        tracing::error!(error = %e, "seed_defaults: project insert failed");
        return;
    }
    let envs = [
        ("dev", "Development", "#94a3b8", 0_i64),
        ("staging", "Staging", "#f59e0b", 1_i64),
        ("prod", "Production", "#ef4444", 2_i64),
    ];
    for (key, name, color, sort) in envs {
        let _ = sqlx::query(
            "INSERT INTO environments (id, project_id, key, name, color, require_approval, sort_order, created_at) \
             VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
        )
        .bind(crate::models::new_id())
        .bind(&id)
        .bind(key)
        .bind(name)
        .bind(color)
        .bind(sort)
        .bind(&now)
        .execute(&**state.db())
        .await;
    }
    tracing::info!(project_id = %id, "seeded default project");
}
