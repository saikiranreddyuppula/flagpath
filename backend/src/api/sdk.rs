use std::collections::HashMap;

use axum::extract::State;
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE, ETAG, IF_NONE_MATCH};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use sqlx::Row;

use crate::auth::{require_scope, ApiKeyAuth};
use crate::error::ApiError;
use crate::evaluator::{
    EvalContext, EvalFlag, EvalFlagState, EvalReason, EvalResult, EvalSegment, Evaluator,
    Prerequisite, Rollout, Rule, Condition,
};
use crate::models::{now_iso, Environment, ExposureSample, Flag, FlagState, Project, Segment};
use crate::state::AppState;

/// Sampling parameters for exposure capture. Below `EXPOSURE_WARMUP` total
/// stored exposures for a (flag, env), we keep everything so the dashboard
/// has signal on freshly-instrumented flags. After warmup we keep a
/// `EXPOSURE_SAMPLE_RATE` fraction of new events.
const EXPOSURE_WARMUP: i64 = 100;
const EXPOSURE_SAMPLE_RATE: f64 = 0.05;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/sdk/v1/config", get(config))
        .route("/sdk/v1/evaluate", post(evaluate))
        .route("/sdk/v1/events", post(events))
}

async fn config(
    State(state): State<AppState>,
    auth: ApiKeyAuth,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    require_scope(&auth, "read")?;
    let env_id = auth
        .environment_id
        .as_deref()
        .ok_or_else(|| ApiError::with_status(StatusCode::FORBIDDEN, "key_not_env_scoped"))?;
    let env = Environment::get(state.db(), env_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;
    if env.project_id != auth.project_id {
        return Err(ApiError::not_found());
    }
    let project = Project::get(state.db(), &auth.project_id)
        .await
        .map_err(ApiError::from)?
        .ok_or(ApiError::not_found())?;

    let payload = build_config_payload(&state, &project, &env, &auth.kind).await?;
    let body = serde_json::to_vec(&payload).map_err(|e| ApiError::internal(e.to_string()))?;

    // ETag is a stable fingerprint of the body. We use a fast 64-bit hash
    // (FxHash-style fold over std::hash) — small enough to be a good cache
    // key, deterministic enough that identical bodies match. Gzip is applied
    // by the tower-http compression layer mounted upstream.
    let etag = format!("\"{}\"", body_etag(&body));

    if let Some(if_none) = headers.get(IF_NONE_MATCH).and_then(|v| v.to_str().ok()) {
        if if_none == etag {
            return Ok((StatusCode::NOT_MODIFIED, [(ETAG, etag)]).into_response());
        }
    }

    let mut resp_headers = HeaderMap::new();
    resp_headers.insert(ETAG, HeaderValue::from_str(&etag).unwrap());
    resp_headers.insert(
        CACHE_CONTROL,
        HeaderValue::from_static("private, max-age=30"),
    );
    resp_headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );

    crate::api::sdk::touch_last_used(&state, &auth.id).await;

    Ok((StatusCode::OK, resp_headers, body).into_response())
}

async fn build_config_payload(
    state: &AppState,
    project: &Project,
    env: &Environment,
    key_kind: &str,
) -> Result<serde_json::Value, ApiError> {
    let flags = Flag::list_for_project(state.db(), &project.id)
        .await
        .map_err(ApiError::from)?;
    let segments = Segment::list_for_project(state.db(), &project.id)
        .await
        .map_err(ApiError::from)?;

    let mut flags_out = Vec::with_capacity(flags.len());
    for f in flags {
        if f.archived {
            continue;
        }
        if key_kind == "client" && !f.client_visible {
            continue;
        }
        let state_row = FlagState::get(state.db(), &f.id, &env.id)
            .await
            .map_err(ApiError::from)?;
        let rules: serde_json::Value =
            serde_json::from_str(&serde_json::to_string(&state_row.rules).unwrap_or("[]".into()))
                .unwrap_or(serde_json::Value::Null);

        flags_out.push(json!({
            "key": f.key,
            "kind": f.kind,
            "variants": f.variants,
            "default_variant": f.default_variant,
            "client_visible": f.client_visible,
            "prerequisites": f.prerequisites,
            "version": 1,
            "state": {
                "enabled": state_row.enabled,
                "default_variant_override": state_row.default_variant_override,
                "rules": rules,
            },
        }));
    }

    let segs_out: Vec<serde_json::Value> = segments
        .iter()
        .map(|s| json!({ "key": s.key, "conditions": s.conditions, "version": 1 }))
        .collect();

    // NOTE: deliberately NO `generated_at` / wall-clock timestamps in the body —
    // the response body must be deterministic so that body-hash ETags stay stable
    // across requests when the underlying ruleset hasn't changed (else
    // If-None-Match → 304 short-circuiting never kicks in).
    Ok(json!({
        "environment": { "id": env.id, "key": env.key, "name": env.name },
        "project": { "id": project.id, "key": project.key, "name": project.name },
        "flags": flags_out,
        "segments": segs_out,
    }))
}

#[derive(Debug, Deserialize)]
pub struct EvaluateBody {
    pub flag_key: String,
    pub context: serde_json::Value,
}

async fn evaluate(
    State(state): State<AppState>,
    auth: ApiKeyAuth,
    Json(body): Json<EvaluateBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_scope(&auth, "evaluate")?;
    let env_id = auth
        .environment_id
        .as_deref()
        .ok_or_else(|| ApiError::with_status(StatusCode::FORBIDDEN, "key_not_env_scoped"))?;

    // Build the evaluator inputs from the persisted state of the project.
    let project_id = auth.project_id.clone();
    let flags = Flag::list_for_project(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?;
    let segments = Segment::list_for_project(state.db(), &project_id)
        .await
        .map_err(ApiError::from)?;

    let target = match flags.iter().find(|f| f.key == body.flag_key) {
        Some(f) => f.clone(),
        None => {
            return Ok(Json(json!({
                "flag_key": body.flag_key,
                "variant": "",
                "value": serde_json::Value::Null,
                "reason": EvalReason::error("FLAG_NOT_FOUND"),
                "flag_version": 0,
            })));
        }
    };

    if auth.kind == "client" && !target.client_visible {
        return Err(ApiError::not_found());
    }

    let mut flags_map: HashMap<String, (EvalFlag, EvalFlagState)> = HashMap::new();
    for f in flags {
        let st = FlagState::get(state.db(), &f.id, env_id)
            .await
            .map_err(ApiError::from)?;
        let ef = to_eval_flag(&f);
        let efs = to_eval_state(&st);
        flags_map.insert(f.key.clone(), (ef, efs));
    }
    let mut segs_map: HashMap<String, EvalSegment> = HashMap::new();
    for s in segments {
        segs_map.insert(s.key.clone(), to_eval_segment(&s));
    }

    let target_state = FlagState::get(state.db(), &target.id, env_id)
        .await
        .map_err(ApiError::from)?;
    let ctx = parse_context(body.context);
    let target_eval = to_eval_flag(&target);
    let result = Evaluator::evaluate_flag(
        &target_eval,
        &to_eval_state(&target_state),
        &ctx,
        &flags_map,
        &segs_map,
    );

    increment_eval_count(&state, &target.id, env_id).await;
    crate::api::sdk::touch_last_used(&state, &auth.id).await;

    Ok(Json(result_to_response(&body.flag_key, &result)))
}

fn result_to_response(flag_key: &str, r: &EvalResult) -> serde_json::Value {
    json!({
        "flag_key": flag_key,
        "variant": r.variant,
        "value": r.value,
        "reason": r.reason,
        "flag_version": 1,
    })
}

#[derive(Debug, Deserialize)]
pub struct EventsBody {
    pub events: Vec<EvalEvent>,
}

#[derive(Debug, Deserialize)]
pub struct EvalEvent {
    pub flag_key: String,
    #[serde(default)]
    pub variant: Option<String>,
    #[serde(default)]
    pub ts: Option<String>,
    #[serde(default)]
    pub reason_kind: Option<String>,
    #[serde(default)]
    pub rule_id: Option<String>,
    /// SHA-256 hex of the JSON-serialised evaluation context. Computed by the
    /// SDK so we never see raw PII — but we can still surface "this context
    /// has been bucketed N times" in the dashboard.
    #[serde(default)]
    pub context_hash: Option<String>,
    /// When set to "conversion", the event is logged in `conversion_events`
    /// instead of incrementing exposure counters. Used by the experimentation
    /// A/B stats pipeline.
    #[serde(default)]
    pub event_type: Option<String>,
    /// Conversion event name (e.g. "signup"). Required when `event_type`
    /// is "conversion".
    #[serde(default)]
    pub event_name: Option<String>,
}

async fn events(
    State(state): State<AppState>,
    auth: ApiKeyAuth,
    Json(body): Json<EventsBody>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_scope(&auth, "events")?;
    let env_id = auth
        .environment_id
        .as_deref()
        .ok_or_else(|| ApiError::with_status(StatusCode::FORBIDDEN, "key_not_env_scoped"))?;
    let project_id = auth.project_id.clone();
    for evt in &body.events {
        let Some(flag) = Flag::get_by_key(state.db(), &project_id, &evt.flag_key)
            .await
            .map_err(ApiError::from)?
        else {
            continue;
        };

        // Conversion events: log in `conversion_events` and skip exposure
        // accounting. The variant the user *saw* is backfilled from the most
        // recent `exposure_samples` row for the same context_hash; if none
        // exists, we store NULL and the A/B stats endpoint will treat it as
        // unattributed.
        if evt.event_type.as_deref() == Some("conversion") {
            let Some(event_name) = evt.event_name.as_deref() else {
                continue;
            };
            let context_hash = evt.context_hash.as_deref().unwrap_or("");
            let variant_seen = lookup_variant_seen(&state, &flag.id, env_id, context_hash).await;
            let _ = crate::models::ConversionEvent::insert(
                state.db(),
                &project_id,
                env_id,
                &flag.id,
                event_name,
                context_hash,
                variant_seen.as_deref(),
            )
            .await;
            continue;
        }

        // Always bump the aggregate counter (legacy behaviour) and the
        // variant-granular rollup. `variant` may be missing on errored
        // evaluations — fall back to the flag's default in that case so the
        // rollup row still represents a real outcome.
        increment_eval_count(&state, &flag.id, env_id).await;
        let variant = evt
            .variant
            .clone()
            .unwrap_or_else(|| flag.default_variant.clone());
        increment_variant_count(&state, &flag.id, env_id, &variant).await;

        // Exposure sampling. Keep everything for the first N exposures of a
        // freshly-instrumented (flag, env); after that, downsample so we don't
        // store every single evaluation. The `count_for_flag_env` lookup is
        // cheap (single integer aggregate) and on the same connection pool.
        let should_store = match ExposureSample::count_for_flag_env(state.db(), &flag.id, env_id)
            .await
        {
            Ok(c) if c < EXPOSURE_WARMUP => true,
            Ok(_) => rand::random::<f64>() < EXPOSURE_SAMPLE_RATE,
            Err(e) => {
                tracing::warn!(error = %e, "exposure count query failed; skipping sample");
                false
            }
        };
        if should_store {
            let _ = ExposureSample::insert(
                state.db(),
                &flag.id,
                env_id,
                &variant,
                evt.context_hash.as_deref().unwrap_or(""),
                evt.reason_kind.as_deref(),
                evt.rule_id.as_deref(),
                evt.ts.as_deref(),
            )
            .await;
        }
    }
    Ok(Json(json!({ "accepted": body.events.len() })))
}

/// Look up the most recent exposure for (flag, env, context_hash) and return
/// the variant the user was assigned, if any. Used to backfill `variant_seen`
/// when ingesting a conversion event.
async fn lookup_variant_seen(
    state: &AppState,
    flag_id: &str,
    env_id: &str,
    context_hash: &str,
) -> Option<String> {
    if context_hash.is_empty() {
        return None;
    }
    let row = sqlx::query(
        "SELECT variant FROM exposure_samples \
         WHERE flag_id = ? AND environment_id = ? AND context_hash = ? \
         ORDER BY evaluated_at DESC LIMIT 1",
    )
    .bind(flag_id)
    .bind(env_id)
    .bind(context_hash)
    .fetch_optional(&**state.db())
    .await
    .ok()
    .flatten()?;
    row.try_get::<String, _>("variant").ok()
}

/// Variant-granular rollup. Mirrors `increment_eval_count` but keys on
/// (flag, env, day, variant). Portable across all three drivers via
/// "try UPDATE first, INSERT on miss".
async fn increment_variant_count(state: &AppState, flag_id: &str, env_id: &str, variant: &str) {
    let day = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let now = now_iso();
    let res = sqlx::query(
        "UPDATE flag_eval_variant_stats SET count = count + 1, last_evaluated_at = ? \
         WHERE flag_id = ? AND environment_id = ? AND day = ? AND variant = ?",
    )
    .bind(&now)
    .bind(flag_id)
    .bind(env_id)
    .bind(&day)
    .bind(variant)
    .execute(&**state.db())
    .await;
    let updated = res.map(|r| r.rows_affected()).unwrap_or(0);
    if updated == 0 {
        let _ = sqlx::query(
            "INSERT INTO flag_eval_variant_stats \
             (flag_id, environment_id, day, variant, count, last_evaluated_at) \
             VALUES (?, ?, ?, ?, 1, ?)",
        )
        .bind(flag_id)
        .bind(env_id)
        .bind(&day)
        .bind(variant)
        .bind(&now)
        .execute(&**state.db())
        .await;
    }
}

// === helpers =====================================================

pub(crate) async fn touch_last_used(state: &AppState, key_id: &str) {
    let _ = sqlx::query("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
        .bind(now_iso())
        .bind(key_id)
        .execute(&**state.db())
        .await;
}

async fn increment_eval_count(state: &AppState, flag_id: &str, env_id: &str) {
    let day = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let now = now_iso();
    // SQLite/MySQL/PG-portable: try update first, then insert if missing.
    let res = sqlx::query(
        "UPDATE flag_eval_stats SET count = count + 1, last_evaluated_at = ? \
         WHERE flag_id = ? AND environment_id = ? AND day = ?",
    )
    .bind(&now)
    .bind(flag_id)
    .bind(env_id)
    .bind(&day)
    .execute(&**state.db())
    .await;
    let updated = res.map(|r| r.rows_affected()).unwrap_or(0);
    if updated == 0 {
        let _ = sqlx::query(
            "INSERT INTO flag_eval_stats (flag_id, environment_id, day, count, last_evaluated_at) \
             VALUES (?, ?, ?, 1, ?)",
        )
        .bind(flag_id)
        .bind(env_id)
        .bind(&day)
        .bind(&now)
        .execute(&**state.db())
        .await;
    }
}

fn parse_context(v: serde_json::Value) -> EvalContext {
    let mut ctx = EvalContext::default();
    if let Some(obj) = v.as_object() {
        for (k, v) in obj {
            ctx.attrs.insert(k.clone(), v.clone());
        }
    }
    ctx
}

fn to_eval_flag(f: &Flag) -> EvalFlag {
    EvalFlag {
        key: f.key.clone(),
        kind: f.kind.clone(),
        variants: f.variants.clone(),
        default_variant: f.default_variant.clone(),
        archived: f.archived,
        prerequisites: f
            .prerequisites
            .iter()
            .filter_map(|p| {
                Some(Prerequisite {
                    flag_key: p.get("flag_key")?.as_str()?.to_string(),
                    variant: p.get("variant")?.as_str()?.to_string(),
                })
            })
            .collect(),
    }
}

fn to_eval_state(s: &FlagState) -> EvalFlagState {
    let rules: Vec<Rule> = s
        .rules
        .iter()
        .filter_map(|r| {
            let id = r.get("id")?.as_str()?.to_string();
            let conditions = r
                .get("conditions")
                .and_then(|c| c.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|c| {
                            let attr = c.get("attribute")?.as_str()?.to_string();
                            let op = c.get("op")?.as_str()?.to_string();
                            let values = c
                                .get("values")
                                .and_then(|v| v.as_array())
                                .cloned()
                                .unwrap_or_default();
                            Some(Condition {
                                attribute: attr,
                                op,
                                values,
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            let rollout = Rollout::parse(r.get("rollout")?).ok()?;
            Some(Rule {
                id,
                description: r.get("description").and_then(|s| s.as_str()).map(String::from),
                conditions,
                rollout,
            })
        })
        .collect();
    EvalFlagState {
        enabled: s.enabled,
        default_variant_override: s.default_variant_override.clone(),
        rules,
    }
}

fn to_eval_segment(s: &Segment) -> EvalSegment {
    EvalSegment {
        key: s.key.clone(),
        conditions: s
            .conditions
            .iter()
            .filter_map(|c| {
                Some(Condition {
                    attribute: c.get("attribute")?.as_str()?.to_string(),
                    op: c.get("op")?.as_str()?.to_string(),
                    values: c
                        .get("values")
                        .and_then(|v| v.as_array())
                        .cloned()
                        .unwrap_or_default(),
                })
            })
            .collect(),
    }
}

/// FNV-1a 64-bit hash. Deterministic across processes and machines, so
/// `If-None-Match` works for clients that have cached an ETag from a prior
/// run. Sufficient as a cache key — collision tolerance is fine because the
/// only consequence of a collision is a stale 304.
fn body_etag(bytes: &[u8]) -> String {
    const OFFSET: u64 = 0xcbf29ce484222325;
    const PRIME: u64 = 0x00000100000001B3;
    let mut h = OFFSET;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(PRIME);
    }
    format!("{:016x}", h)
}
