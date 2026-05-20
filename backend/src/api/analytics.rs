//! Observability/analytics endpoints. Reads from the rollup tables populated
//! by the `/sdk/v1/events` handler; never writes.
//!
//! Routes:
//!   - `GET /analytics/eval-stats?project_id=&env_id=&flag_id?=&range=7d`
//!       returns `{ series: [{day, count, variant?}], totals_by_variant: {..} }`.
//!   - `GET /analytics/exposures?flag_id=&env_id=&limit=50`
//!       paginated recent sampled exposures for a flag.
//!   - `GET /analytics/flag-summary?flag_id=&env_id=&range=7d`
//!       totals + per-variant distribution + last_evaluated_at.
//!
//! Authn: dashboard JWT (provided by the JWT middleware on the dashboard
//! chain). Authz: caller must have `audit:read` or `flag:read`.
use axum::extract::{Query, State};
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::ExposureSample;
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/analytics/eval-stats", get(eval_stats))
        .route("/analytics/exposures", get(exposures))
        .route("/analytics/flag-summary", get(flag_summary))
}

/// Either of `audit:read` or `flag:read` is enough. We deliberately fall
/// through on the first match instead of returning the union — the response
/// shape is identical for both.
fn require_observability_read(user: &AuthUser) -> Result<(), ApiError> {
    if user.has_permission("audit:read") || user.has_permission("flag:read") {
        return Ok(());
    }
    // Surface the "more specific" required perm in the error envelope so the
    // dashboard can render the right copy.
    user.require_permission("flag:read")
}

/// Parse a `7d` / `24h` / `30d` range token into an ISO timestamp `since`.
/// Anything we don't recognise falls back to 7 days. Returns the ISO string
/// directly because that's what every query downstream wants to bind.
fn parse_range_since(range: Option<&str>) -> String {
    let r = range.unwrap_or("7d").to_ascii_lowercase();
    let dur = match r.as_str() {
        "24h" | "1d" => chrono::Duration::hours(24),
        "30d" => chrono::Duration::days(30),
        "90d" => chrono::Duration::days(90),
        _ => chrono::Duration::days(7),
    };
    let since = chrono::Utc::now() - dur;
    since.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// `day` is stored as `YYYY-MM-DD`, so the cheapest "since" check is the
/// stringified date floor. Returns e.g. `2026-05-11`.
fn since_day_floor(range: Option<&str>) -> String {
    let r = range.unwrap_or("7d").to_ascii_lowercase();
    let days = match r.as_str() {
        "24h" | "1d" => 1,
        "30d" => 30,
        "90d" => 90,
        _ => 7,
    };
    let floor = chrono::Utc::now() - chrono::Duration::days(days);
    floor.format("%Y-%m-%d").to_string()
}

#[derive(Debug, Deserialize)]
pub struct EvalStatsQuery {
    pub project_id: Option<String>,
    pub env_id: Option<String>,
    pub flag_id: Option<String>,
    pub range: Option<String>,
    pub group_by_variant: Option<bool>,
}

async fn eval_stats(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<EvalStatsQuery>,
) -> Result<Json<Value>, ApiError> {
    require_observability_read(&user)?;

    let day_floor = since_day_floor(q.range.as_deref());
    let group_by_variant = q.group_by_variant.unwrap_or(false) || q.flag_id.is_some();

    // The variant-granular table is the source of truth when caller wants
    // per-variant breakdown; otherwise we aggregate the same table by day so
    // legacy `flag_eval_stats` rows (which lack variant info) don't double-
    // count.
    let mut series: Vec<Value> = Vec::new();
    let mut totals: std::collections::BTreeMap<String, i64> = std::collections::BTreeMap::new();

    if group_by_variant {
        let mut sql = String::from(
            "SELECT v.day AS day, v.variant AS variant, SUM(v.count) AS c \
             FROM flag_eval_variant_stats v",
        );
        let mut joins = String::new();
        let mut where_sql = String::from(" WHERE v.day >= ?");
        let mut binds: Vec<String> = vec![day_floor.clone()];
        if let Some(env_id) = &q.env_id {
            where_sql.push_str(" AND v.environment_id = ?");
            binds.push(env_id.clone());
        }
        if let Some(flag_id) = &q.flag_id {
            where_sql.push_str(" AND v.flag_id = ?");
            binds.push(flag_id.clone());
        } else if let Some(pid) = &q.project_id {
            joins.push_str(" JOIN flags f ON f.id = v.flag_id");
            where_sql.push_str(" AND f.project_id = ?");
            binds.push(pid.clone());
        }
        sql.push_str(&joins);
        sql.push_str(&where_sql);
        sql.push_str(" GROUP BY v.day, v.variant ORDER BY v.day ASC");

        let mut query = sqlx::query(&sql);
        for b in &binds {
            query = query.bind(b);
        }
        let rows = query
            .fetch_all(&**state.db())
            .await
            .map_err(ApiError::from)?;
        for r in rows {
            let day: String = r.try_get("day").unwrap_or_default();
            let variant: String = r.try_get("variant").unwrap_or_default();
            let c: i64 = r.try_get("c").unwrap_or(0);
            series.push(json!({"day": day, "variant": variant, "count": c}));
            *totals.entry(variant).or_insert(0) += c;
        }
    } else {
        // Aggregate by day, summing across variants. Use the variant rollup
        // table so totals stay in sync with the per-variant view.
        let mut sql = String::from(
            "SELECT v.day AS day, SUM(v.count) AS c FROM flag_eval_variant_stats v",
        );
        let mut joins = String::new();
        let mut where_sql = String::from(" WHERE v.day >= ?");
        let mut binds: Vec<String> = vec![day_floor.clone()];
        if let Some(env_id) = &q.env_id {
            where_sql.push_str(" AND v.environment_id = ?");
            binds.push(env_id.clone());
        }
        if let Some(pid) = &q.project_id {
            joins.push_str(" JOIN flags f ON f.id = v.flag_id");
            where_sql.push_str(" AND f.project_id = ?");
            binds.push(pid.clone());
        }
        sql.push_str(&joins);
        sql.push_str(&where_sql);
        sql.push_str(" GROUP BY v.day ORDER BY v.day ASC");

        let mut query = sqlx::query(&sql);
        for b in &binds {
            query = query.bind(b);
        }
        let rows = query
            .fetch_all(&**state.db())
            .await
            .map_err(ApiError::from)?;
        for r in rows {
            let day: String = r.try_get("day").unwrap_or_default();
            let c: i64 = r.try_get("c").unwrap_or(0);
            series.push(json!({"day": day, "count": c}));
        }
    }

    // Top-N flags helper. We only return this when the caller did not pin a
    // single flag — otherwise it's meaningless.
    let top_flags = if q.flag_id.is_none() {
        let mut sql = String::from(
            "SELECT v.flag_id AS flag_id, f.key AS flag_key, SUM(v.count) AS c \
             FROM flag_eval_variant_stats v JOIN flags f ON f.id = v.flag_id",
        );
        let mut where_sql = String::from(" WHERE v.day >= ?");
        let mut binds: Vec<String> = vec![day_floor.clone()];
        if let Some(env_id) = &q.env_id {
            where_sql.push_str(" AND v.environment_id = ?");
            binds.push(env_id.clone());
        }
        if let Some(pid) = &q.project_id {
            where_sql.push_str(" AND f.project_id = ?");
            binds.push(pid.clone());
        }
        sql.push_str(&where_sql);
        sql.push_str(" GROUP BY v.flag_id, f.key ORDER BY c DESC LIMIT 10");

        let mut query = sqlx::query(&sql);
        for b in &binds {
            query = query.bind(b);
        }
        let rows = query
            .fetch_all(&**state.db())
            .await
            .map_err(ApiError::from)?;
        rows.into_iter()
            .map(|r| {
                json!({
                    "flag_id": r.try_get::<String, _>("flag_id").unwrap_or_default(),
                    "flag_key": r.try_get::<String, _>("flag_key").unwrap_or_default(),
                    "count": r.try_get::<i64, _>("c").unwrap_or(0),
                })
            })
            .collect()
    } else {
        Vec::new()
    };

    Ok(Json(json!({
        "series": series,
        "totals_by_variant": totals,
        "top_flags": top_flags,
        "range": q.range.clone().unwrap_or_else(|| "7d".into()),
    })))
}

#[derive(Debug, Deserialize)]
pub struct ExposuresQuery {
    pub flag_id: String,
    pub env_id: Option<String>,
    pub range: Option<String>,
    pub limit: Option<i64>,
    pub cursor: Option<String>,
}

async fn exposures(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ExposuresQuery>,
) -> Result<Json<Value>, ApiError> {
    require_observability_read(&user)?;

    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let since = parse_range_since(q.range.as_deref());

    // For pagination we use `evaluated_at|id` as a cursor (mirrors the audit
    // endpoint). The list_for_flag helper doesn't itself support a cursor, so
    // we tighten `since` with the cursor timestamp when present.
    let effective_since = match q.cursor.as_deref().and_then(|c| c.split_once('|')) {
        Some((ts, _)) => ts.to_string(),
        None => since.clone(),
    };

    // We fetch limit+1 to detect whether a next page exists; if the cursor
    // suppresses the boundary row we won't double-emit it.
    let rows = ExposureSample::list_for_flag(
        state.db(),
        &q.flag_id,
        q.env_id.as_deref(),
        Some(&effective_since),
        limit + 1,
    )
    .await
    .map_err(ApiError::from)?;

    let extra = rows.len() > limit as usize;
    let take = if extra { limit as usize } else { rows.len() };
    let mut items: Vec<Value> = Vec::with_capacity(take);
    for r in rows.iter().take(take) {
        items.push(json!({
            "id": r.id,
            "flag_id": r.flag_id,
            "environment_id": r.environment_id,
            "variant": r.variant,
            "context_hash": r.context_hash,
            "reason_kind": r.reason_kind,
            "rule_id": r.rule_id,
            "evaluated_at": r.evaluated_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        }));
    }
    let mut next_cursor: Value = Value::Null;
    if extra {
        if let Some(last) = rows.get(take - 1) {
            let ts = last
                .evaluated_at
                .to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
            next_cursor = json!(format!("{ts}|{}", last.id));
        }
    }

    Ok(Json(json!({ "items": items, "next_cursor": next_cursor })))
}

#[derive(Debug, Deserialize)]
pub struct FlagSummaryQuery {
    pub flag_id: String,
    pub env_id: Option<String>,
    pub range: Option<String>,
}

async fn flag_summary(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<FlagSummaryQuery>,
) -> Result<Json<Value>, ApiError> {
    require_observability_read(&user)?;

    let day_floor = since_day_floor(q.range.as_deref());

    // Totals + distribution (over the requested window).
    let mut sql = String::from(
        "SELECT variant, SUM(count) AS c, MAX(last_evaluated_at) AS last_evaluated_at \
         FROM flag_eval_variant_stats WHERE flag_id = ? AND day >= ?",
    );
    let mut binds: Vec<String> = vec![q.flag_id.clone(), day_floor.clone()];
    if let Some(env_id) = &q.env_id {
        sql.push_str(" AND environment_id = ?");
        binds.push(env_id.clone());
    }
    sql.push_str(" GROUP BY variant ORDER BY c DESC");

    let mut query = sqlx::query(&sql);
    for b in &binds {
        query = query.bind(b);
    }
    let rows = query
        .fetch_all(&**state.db())
        .await
        .map_err(ApiError::from)?;

    let mut distribution: Vec<Value> = Vec::with_capacity(rows.len());
    let mut total: i64 = 0;
    let mut last_evaluated_at: Option<String> = None;
    for r in rows {
        let variant: String = r.try_get("variant").unwrap_or_default();
        let c: i64 = r.try_get("c").unwrap_or(0);
        let last: Option<String> = r.try_get("last_evaluated_at").ok();
        total += c;
        if let Some(t) = last {
            if last_evaluated_at.as_deref().map_or(true, |cur| t.as_str() > cur) {
                last_evaluated_at = Some(t);
            }
        }
        distribution.push(json!({"variant": variant, "count": c}));
    }

    Ok(Json(json!({
        "flag_id": q.flag_id,
        "range": q.range.clone().unwrap_or_else(|| "7d".into()),
        "total": total,
        "last_evaluated_at": last_evaluated_at,
        "distribution": distribution,
    })))
}
