//! Experimentation routes: mutex groups, A/B z-test stats, auto-graduating
//! rollouts.
//!
//! Three concerns share this module because they all hang off "flag X is
//! part of an experiment": grouping flags so a context never sees two of
//! them at once, comparing variant conversion rates, and scheduling
//! progressive weight changes.

use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;

use crate::audit;
use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::models::{
    new_id, now_iso, ConversionEvent, Environment, ExperimentGroup, ExperimentGroupFlag, Flag,
    Project,
};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/projects/:project_id/experiment-groups",
            get(list_groups).post(create_group),
        )
        .route(
            "/experiment-groups/:id",
            get(read_group).patch(update_group).delete(delete_group),
        )
        .route(
            "/experiment-groups/:id/flags",
            post(bind_flag),
        )
        .route(
            "/experiment-groups/:id/flags/:flag_id",
            delete(unbind_flag),
        )
        .route("/flags/:id/stats", get(flag_stats))
        .route(
            "/flags/:id/rollouts/auto-graduate",
            post(create_auto_graduate),
        )
}

// ===== group CRUD ============================================================

async fn list_groups(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(project_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let groups = ExperimentGroup::list_for_project(state.db(), &project.id)
        .await
        .map_err(ApiError::from)?;
    let mut out = Vec::with_capacity(groups.len());
    for g in groups {
        let flags = ExperimentGroupFlag::list_for_group(state.db(), &g.id)
            .await
            .map_err(ApiError::from)?;
        out.push(json!({
            "id": g.id,
            "project_id": g.project_id,
            "key": g.key,
            "name": g.name,
            "description": g.description,
            "traffic_percent": g.traffic_percent,
            "created_at": g.created_at,
            "flags": flags,
        }));
    }
    Ok(Json(json!({ "items": out })))
}

#[derive(Debug, Deserialize)]
pub struct CreateGroupBody {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub traffic_percent: Option<i64>,
}

async fn create_group(
    State(state): State<AppState>,
    user: AuthUser,
    Path(project_id): Path<String>,
    Json(body): Json<CreateGroupBody>,
) -> Result<(StatusCode, Json<ExperimentGroup>), ApiError> {
    let project = Project::resolve(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if body.key.is_empty() || body.name.is_empty() {
        return Err(ApiError::validation("key_or_name_invalid"));
    }
    let tp = body.traffic_percent.unwrap_or(100).clamp(0, 100);
    let g = ExperimentGroup::create(
        state.db(),
        &project.id,
        &body.key,
        &body.name,
        body.description.as_deref(),
        tp,
    )
    .await
    .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "experiment_group.created",
        "experiment_group",
        Some(&g.id),
        Some(&project.id),
        None,
        json!({ "key": g.key, "name": g.name, "traffic_percent": g.traffic_percent }),
    )
    .await;
    Ok((StatusCode::CREATED, Json(g)))
}

async fn read_group(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let g = ExperimentGroup::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let flags = ExperimentGroupFlag::list_for_group(state.db(), &g.id)
        .await
        .map_err(ApiError::from)?;
    Ok(Json(json!({
        "id": g.id,
        "project_id": g.project_id,
        "key": g.key,
        "name": g.name,
        "description": g.description,
        "traffic_percent": g.traffic_percent,
        "created_at": g.created_at,
        "flags": flags,
    })))
}

#[derive(Debug, Deserialize)]
pub struct UpdateGroupBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub traffic_percent: Option<i64>,
}

async fn update_group(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpdateGroupBody>,
) -> Result<Json<ExperimentGroup>, ApiError> {
    let existing = ExperimentGroup::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let tp = body.traffic_percent.map(|t| t.clamp(0, 100));
    ExperimentGroup::update(state.db(), &id, body.name.as_deref(), body.description.as_deref(), tp)
        .await
        .map_err(ApiError::from)?;
    let g = ExperimentGroup::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    audit::log(
        &state,
        Some(&user.id),
        "experiment_group.updated",
        "experiment_group",
        Some(&g.id),
        Some(&existing.project_id),
        None,
        json!({ "name": g.name, "traffic_percent": g.traffic_percent }),
    )
    .await;
    Ok(Json(g))
}

async fn delete_group(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let g = ExperimentGroup::get(state.db(), &id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let ok = ExperimentGroup::delete(state.db(), &id)
        .await
        .map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found());
    }
    audit::log(
        &state,
        Some(&user.id),
        "experiment_group.deleted",
        "experiment_group",
        Some(&g.id),
        Some(&g.project_id),
        None,
        json!({ "key": g.key }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

// ===== flag bindings =========================================================

#[derive(Debug, Deserialize)]
pub struct BindFlagBody {
    pub flag_id: String,
    pub slice_start: i64,
    pub slice_end: i64,
    #[serde(default)]
    pub variant: Option<String>,
}

async fn bind_flag(
    State(state): State<AppState>,
    user: AuthUser,
    Path(group_id): Path<String>,
    Json(body): Json<BindFlagBody>,
) -> Result<Json<ExperimentGroupFlag>, ApiError> {
    let g = ExperimentGroup::get(state.db(), &group_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let flag = Flag::get(state.db(), &body.flag_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if flag.project_id != g.project_id {
        return Err(ApiError::validation("flag_outside_project"));
    }
    if body.slice_start < 0
        || body.slice_end > 10000
        || body.slice_start >= body.slice_end
    {
        return Err(ApiError::validation("slice_out_of_range"));
    }
    // Reject overlap with other flags already in this group — that's the whole
    // point of mutex groups.
    let existing = ExperimentGroupFlag::list_for_group(state.db(), &group_id)
        .await
        .map_err(ApiError::from)?;
    for e in &existing {
        if e.flag_id == body.flag_id {
            continue;
        }
        let overlap = body.slice_start < e.slice_end && e.slice_start < body.slice_end;
        if overlap {
            return Err(ApiError::conflict("slice_overlap"));
        }
    }
    ExperimentGroupFlag::upsert(
        state.db(),
        &group_id,
        &body.flag_id,
        body.slice_start,
        body.slice_end,
        body.variant.as_deref(),
    )
    .await
    .map_err(ApiError::from)?;
    audit::log(
        &state,
        Some(&user.id),
        "experiment_group.flag_bound",
        "experiment_group",
        Some(&group_id),
        Some(&g.project_id),
        None,
        json!({ "flag_id": body.flag_id, "slice": [body.slice_start, body.slice_end] }),
    )
    .await;
    Ok(Json(ExperimentGroupFlag {
        group_id,
        flag_id: body.flag_id,
        slice_start: body.slice_start,
        slice_end: body.slice_end,
        variant: body.variant,
    }))
}

async fn unbind_flag(
    State(state): State<AppState>,
    user: AuthUser,
    Path((group_id, flag_id)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    let g = ExperimentGroup::get(state.db(), &group_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let ok = ExperimentGroupFlag::delete(state.db(), &group_id, &flag_id)
        .await
        .map_err(ApiError::from)?;
    if !ok {
        return Err(ApiError::not_found());
    }
    audit::log(
        &state,
        Some(&user.id),
        "experiment_group.flag_unbound",
        "experiment_group",
        Some(&group_id),
        Some(&g.project_id),
        None,
        json!({ "flag_id": flag_id }),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

// ===== A/B stats =============================================================

#[derive(Debug, Deserialize)]
pub struct StatsQuery {
    pub env_id: String,
    pub conversion_event: String,
    #[serde(default)]
    pub range: Option<String>,
}

async fn flag_stats(
    State(state): State<AppState>,
    _user: AuthUser,
    Path(flag_id): Path<String>,
    Query(q): Query<StatsQuery>,
) -> Result<Json<Value>, ApiError> {
    let flag = Flag::get(state.db(), &flag_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let env = Environment::get(state.db(), &q.env_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if env.project_id != flag.project_id {
        return Err(ApiError::not_found());
    }

    let since_iso = compute_since(q.range.as_deref());
    let exposures = exposures_by_variant(state.db(), &flag.id, &env.id, &since_iso).await?;
    let conv_rows =
        ConversionEvent::count_by_variant(state.db(), &flag.id, &env.id, &q.conversion_event, &since_iso)
            .await
            .map_err(ApiError::from)?;

    let mut variants: Vec<(String, i64, i64)> = exposures
        .iter()
        .map(|(v, n)| {
            let k = conv_rows
                .iter()
                .find_map(|(vs, c)| match vs {
                    Some(s) if s == v => Some(*c),
                    _ => None,
                })
                .unwrap_or(0);
            (v.clone(), *n, k)
        })
        .collect();
    // Ensure variants with conversions but no recorded exposures still appear.
    for (vs, k) in &conv_rows {
        if let Some(v) = vs {
            if !variants.iter().any(|(x, _, _)| x == v) {
                variants.push((v.clone(), 0, *k));
            }
        }
    }

    variants.sort_by(|a, b| a.0.cmp(&b.0));
    let control = variants.first().cloned();
    let out_variants: Vec<Value> = variants
        .iter()
        .enumerate()
        .map(|(idx, (v, n, k))| {
            let is_control = idx == 0;
            let rate = if *n > 0 { *k as f64 / *n as f64 } else { 0.0 };
            let mut obj = json!({
                "variant": v,
                "exposures": n,
                "conversions": k,
                "rate": rate,
                "is_control": is_control,
            });
            if !is_control {
                if let Some((_, n0, k0)) = &control {
                    let ztest = two_proportion_z_test(*k0, *n0, *k, *n);
                    let p0 = if *n0 > 0 { *k0 as f64 / *n0 as f64 } else { 0.0 };
                    let lift_pct = if p0 > 0.0 {
                        ((rate - p0) / p0) * 100.0
                    } else {
                        0.0
                    };
                    obj["lift_pct"] = json!(round4(lift_pct));
                    obj["p_value"] = json!(round4(ztest.p_value));
                    obj["z"] = json!(round4(ztest.z));
                    obj["significant"] = json!(ztest.p_value < 0.05);
                    obj["ci95"] = json!([round4(ztest.ci_low), round4(ztest.ci_high)]);
                }
            }
            obj
        })
        .collect();

    Ok(Json(json!({
        "flag_id": flag.id,
        "flag_key": flag.key,
        "environment_id": env.id,
        "conversion_event": q.conversion_event,
        "range": q.range.unwrap_or_else(|| "7d".into()),
        "variants": out_variants,
    })))
}

fn compute_since(range: Option<&str>) -> String {
    let r = range.unwrap_or("7d");
    let days = match r.strip_suffix('d').and_then(|s| s.parse::<i64>().ok()) {
        Some(n) if n > 0 && n <= 365 => n,
        _ => 7,
    };
    let dt: DateTime<Utc> = Utc::now() - ChronoDuration::days(days);
    dt.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// Pull per-variant exposure counts. Tries `flag_eval_variant_stats` first
/// (richer, day-stamped), falls back to `exposure_samples`, and finally to
/// the aggregate `flag_eval_stats` (which yields a single unnamed bucket).
async fn exposures_by_variant(
    db: &crate::db::DbPool,
    flag_id: &str,
    env_id: &str,
    since_iso: &str,
) -> Result<Vec<(String, i64)>, ApiError> {
    let since_day = &since_iso[..10.min(since_iso.len())];
    // 1. variant stats table
    let res = sqlx::query(
        "SELECT variant, SUM(count) AS c FROM flag_eval_variant_stats \
         WHERE flag_id = ? AND environment_id = ? AND day >= ? GROUP BY variant",
    )
    .bind(flag_id)
    .bind(env_id)
    .bind(since_day)
    .fetch_all(&**db)
    .await;
    if let Ok(rows) = res {
        if !rows.is_empty() {
            let mut out = Vec::new();
            for r in rows {
                let v: String = r.try_get("variant").unwrap_or_default();
                let c: i64 = r.try_get::<i64, _>("c").unwrap_or(0);
                if !v.is_empty() {
                    out.push((v, c));
                }
            }
            if !out.is_empty() {
                return Ok(out);
            }
        }
    }
    // 2. exposure_samples table
    let res2 = sqlx::query(
        "SELECT variant, COUNT(*) AS c FROM exposure_samples \
         WHERE flag_id = ? AND environment_id = ? AND evaluated_at >= ? GROUP BY variant",
    )
    .bind(flag_id)
    .bind(env_id)
    .bind(since_iso)
    .fetch_all(&**db)
    .await;
    if let Ok(rows) = res2 {
        if !rows.is_empty() {
            let mut out = Vec::new();
            for r in rows {
                let v: String = r.try_get("variant").unwrap_or_default();
                let c: i64 = r.try_get::<i64, _>("c").unwrap_or(0);
                out.push((v, c));
            }
            if !out.is_empty() {
                return Ok(out);
            }
        }
    }
    // 3. legacy aggregate fallback — bucket everything under "_all".
    let res3 = sqlx::query(
        "SELECT SUM(count) AS c FROM flag_eval_stats \
         WHERE flag_id = ? AND environment_id = ? AND day >= ?",
    )
    .bind(flag_id)
    .bind(env_id)
    .bind(since_day)
    .fetch_optional(&**db)
    .await
    .map_err(ApiError::from)?;
    let total = res3
        .as_ref()
        .and_then(|r| r.try_get::<i64, _>("c").ok())
        .unwrap_or(0);
    if total == 0 {
        return Ok(Vec::new());
    }
    Ok(vec![("_all".to_string(), total)])
}

struct ZTestResult {
    z: f64,
    p_value: f64,
    ci_low: f64,
    ci_high: f64,
}

/// Two-proportion z-test: control = (k1, n1), treatment = (k2, n2). Returns z,
/// two-sided p-value, and the 95% confidence interval for (p2 - p1).
fn two_proportion_z_test(k1: i64, n1: i64, k2: i64, n2: i64) -> ZTestResult {
    if n1 == 0 || n2 == 0 {
        return ZTestResult { z: 0.0, p_value: 1.0, ci_low: 0.0, ci_high: 0.0 };
    }
    let p1 = k1 as f64 / n1 as f64;
    let p2 = k2 as f64 / n2 as f64;
    let p_pool = (k1 + k2) as f64 / (n1 + n2) as f64;
    let se_pool = (p_pool * (1.0 - p_pool) * (1.0 / n1 as f64 + 1.0 / n2 as f64)).sqrt();
    let z = if se_pool > 0.0 { (p2 - p1) / se_pool } else { 0.0 };
    let p_value = two_sided_p_value(z);
    // Wald CI for the difference uses unpooled SE.
    let se_diff = ((p1 * (1.0 - p1) / n1 as f64) + (p2 * (1.0 - p2) / n2 as f64)).sqrt();
    let diff = p2 - p1;
    ZTestResult {
        z,
        p_value,
        ci_low: diff - 1.96 * se_diff,
        ci_high: diff + 1.96 * se_diff,
    }
}

/// Two-sided p-value for a standard normal z. Uses Abramowitz & Stegun
/// 7.1.26 approximation of erf — accurate to ~1e-7, no external crate
/// needed.
fn two_sided_p_value(z: f64) -> f64 {
    let abs = z.abs();
    let phi = 0.5 * (1.0 + erf(abs / std::f64::consts::SQRT_2));
    2.0 * (1.0 - phi)
}

fn erf(x: f64) -> f64 {
    // Abramowitz & Stegun 7.1.26
    let a1 = 0.254829592_f64;
    let a2 = -0.284496736_f64;
    let a3 = 1.421413741_f64;
    let a4 = -1.453152027_f64;
    let a5 = 1.061405429_f64;
    let p = 0.3275911_f64;
    let sign = if x < 0.0 { -1.0 } else { 1.0 };
    let x = x.abs();
    let t = 1.0 / (1.0 + p * x);
    let y = 1.0 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * (-x * x).exp();
    sign * y
}

fn round4(x: f64) -> f64 {
    if !x.is_finite() {
        return 0.0;
    }
    (x * 10000.0).round() / 10000.0
}

// ===== auto-graduate rollout =================================================

#[derive(Debug, Deserialize)]
pub struct AutoGraduateBody {
    pub env_id: String,
    pub rule_id: String,
    pub target_weights: serde_json::Map<String, Value>,
    pub step_pct: i64,
    pub step_interval_seconds: i64,
    #[serde(default)]
    pub start_at: Option<String>,
}

async fn create_auto_graduate(
    State(state): State<AppState>,
    user: AuthUser,
    Path(flag_id): Path<String>,
    Json(body): Json<AutoGraduateBody>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let flag = Flag::get(state.db(), &flag_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    let env = Environment::get(state.db(), &body.env_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if env.project_id != flag.project_id {
        return Err(ApiError::not_found());
    }
    if body.step_pct <= 0 || body.step_pct > 100 {
        return Err(ApiError::validation("step_pct_out_of_range"));
    }
    if body.step_interval_seconds < 60 {
        return Err(ApiError::validation("step_interval_too_short"));
    }

    let when = match body.start_at.as_deref() {
        Some(s) => DateTime::parse_from_rfc3339(s)
            .map_err(|_| ApiError::validation("start_at_invalid"))?
            .with_timezone(&Utc),
        None => Utc::now() + ChronoDuration::seconds(body.step_interval_seconds),
    };

    // Seed current_weights from the present rule state so the first step
    // doesn't accidentally jump from "unknown" to target.
    let current_weights = read_current_rule_weights(&state, &flag.id, &env.id, &body.rule_id).await?;

    let payload = json!({
        "flag_id": flag.id,
        "env_id": env.id,
        "rule_id": body.rule_id,
        "target_weights": body.target_weights,
        "current_weights": current_weights,
        "step_pct": body.step_pct,
        "step_interval_seconds": body.step_interval_seconds,
    });

    let id = new_id();
    sqlx::query(
        "INSERT INTO scheduled_rollouts \
         (id, flag_id, environment_id, scheduled_for, action, payload, created_by_user_id, status, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
    )
    .bind(&id)
    .bind(&flag.id)
    .bind(&env.id)
    .bind(when.to_rfc3339())
    .bind("graduate_rollout")
    .bind(payload.to_string())
    .bind(&user.id)
    .bind(now_iso())
    .execute(&**state.db())
    .await
    .map_err(ApiError::from)?;

    audit::log(
        &state,
        Some(&user.id),
        "scheduled_rollout.created",
        "scheduled_rollout",
        Some(&id),
        Some(&flag.project_id),
        Some(&env.id),
        json!({
            "action": "graduate_rollout",
            "flag_id": flag.id,
            "rule_id": body.rule_id,
            "step_pct": body.step_pct,
        }),
    )
    .await;

    Ok((StatusCode::CREATED, Json(json!({
        "id": id,
        "flag_id": flag.id,
        "environment_id": env.id,
        "scheduled_for": when.to_rfc3339(),
        "action": "graduate_rollout",
        "payload": payload,
        "status": "pending",
    }))))
}

async fn read_current_rule_weights(
    state: &AppState,
    flag_id: &str,
    env_id: &str,
    rule_id: &str,
) -> Result<serde_json::Map<String, Value>, ApiError> {
    let st = crate::models::FlagState::get(state.db(), flag_id, env_id)
        .await
        .map_err(ApiError::from)?;
    for r in &st.rules {
        if r.get("id").and_then(|v| v.as_str()) == Some(rule_id) {
            if let Some(weights) = r.get("rollout").and_then(|ro| ro.get("weights")) {
                if let Some(obj) = weights.as_object() {
                    return Ok(obj.clone());
                }
            }
            break;
        }
    }
    Ok(serde_json::Map::new())
}
