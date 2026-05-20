//! OpenFeature provider that wraps a Flagstone [`Client`].
//!
//! Compiled when the `openfeature` cargo feature is enabled. Pulls the
//! upstream [`open-feature`] crate (pinned to `0.2.5` so the build stays on
//! the project MSRV `1.77`).
//!
//! # Example
//!
//! ```no_run
//! use std::sync::Arc;
//! use flagstone_sdk::{Client, ClientOptions};
//! use flagstone_sdk::openfeature::FlagstoneProvider;
//! use open_feature::OpenFeature;
//!
//! # async fn run() -> Result<(), Box<dyn std::error::Error>> {
//! let client = Arc::new(Client::new(ClientOptions::new("flg_sk_demo"))?);
//! client.start()?;
//! let mut api = OpenFeature::singleton_mut().await;
//! api.set_provider(FlagstoneProvider::new(Arc::clone(&client))).await;
//! # Ok(()) }
//! ```
//!
//! # Reason mapping
//!
//! Flagstone's structured [`Reason`](crate::Reason) is mapped onto
//! OpenFeature's [`EvaluationReason`] enum as follows:
//!
//! | Flagstone `kind`        | OpenFeature `EvaluationReason` |
//! |-------------------------|--------------------------------|
//! | `TARGETING_MATCH`       | `TargetingMatch`               |
//! | `FALLTHROUGH`           | `Default`                      |
//! | `DISABLED`              | `Disabled`                     |
//! | `ARCHIVED`              | `Disabled`                     |
//! | `PREREQUISITE_FAILED`   | `Other("PREREQUISITE_FAILED")` |
//! | `PREREQUISITE_CYCLE`    | `Error`                        |
//! | `ERROR`                 | `Error`                        |
//! | _other_                 | `Other(kind)`                  |
//!
//! Error reasons additionally surface the structured `error_code` (e.g.
//! `FLAG_NOT_FOUND`) on the returned `EvaluationError`.
use std::sync::Arc;

use open_feature::{
    async_trait,
    provider::{FeatureProvider, ProviderMetadata, ProviderStatus, ResolutionDetails},
    EvaluationContext, EvaluationContextFieldValue, EvaluationError, EvaluationErrorCode,
    EvaluationReason, EvaluationResult, StructValue, Value as OfValue,
};
use serde_json::{Map, Value as JsonValue};

use crate::types::{EvalContext, EvalResult, Reason};
use crate::Client;

/// OpenFeature provider that delegates to a Flagstone [`Client`].
pub struct FlagstoneProvider {
    client: Arc<Client>,
    metadata: ProviderMetadata,
}

impl FlagstoneProvider {
    /// Create a new provider that wraps the given client. The client must
    /// already be configured (and usually started) by the caller.
    pub fn new(client: Arc<Client>) -> Self {
        Self {
            client,
            metadata: ProviderMetadata::new("flagstone"),
        }
    }

    fn evaluate(&self, flag_key: &str, ctx: &EvaluationContext) -> EvalResult {
        let flagstone_ctx = of_context_to_flagstone(ctx);
        self.client.evaluate(flag_key, &flagstone_ctx)
    }
}

#[async_trait]
impl FeatureProvider for FlagstoneProvider {
    fn metadata(&self) -> &ProviderMetadata {
        &self.metadata
    }

    fn status(&self) -> ProviderStatus {
        ProviderStatus::Ready
    }

    async fn resolve_bool_value(
        &self,
        flag_key: &str,
        evaluation_context: &EvaluationContext,
    ) -> EvaluationResult<ResolutionDetails<bool>> {
        let r = self.evaluate(flag_key, evaluation_context);
        if r.reason.is_error() {
            return Err(to_eval_error(&r.reason));
        }
        let v = r
            .value
            .as_bool()
            .ok_or_else(|| type_mismatch_error("bool"))?;
        Ok(build_details(v, &r))
    }

    async fn resolve_int_value(
        &self,
        flag_key: &str,
        evaluation_context: &EvaluationContext,
    ) -> EvaluationResult<ResolutionDetails<i64>> {
        let r = self.evaluate(flag_key, evaluation_context);
        if r.reason.is_error() {
            return Err(to_eval_error(&r.reason));
        }
        let v = r
            .value
            .as_i64()
            .or_else(|| r.value.as_f64().map(|f| f as i64))
            .ok_or_else(|| type_mismatch_error("int"))?;
        Ok(build_details(v, &r))
    }

    async fn resolve_float_value(
        &self,
        flag_key: &str,
        evaluation_context: &EvaluationContext,
    ) -> EvaluationResult<ResolutionDetails<f64>> {
        let r = self.evaluate(flag_key, evaluation_context);
        if r.reason.is_error() {
            return Err(to_eval_error(&r.reason));
        }
        let v = r
            .value
            .as_f64()
            .ok_or_else(|| type_mismatch_error("float"))?;
        Ok(build_details(v, &r))
    }

    async fn resolve_string_value(
        &self,
        flag_key: &str,
        evaluation_context: &EvaluationContext,
    ) -> EvaluationResult<ResolutionDetails<String>> {
        let r = self.evaluate(flag_key, evaluation_context);
        if r.reason.is_error() {
            return Err(to_eval_error(&r.reason));
        }
        let v = r
            .value
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| type_mismatch_error("string"))?;
        Ok(build_details(v, &r))
    }

    async fn resolve_struct_value(
        &self,
        flag_key: &str,
        evaluation_context: &EvaluationContext,
    ) -> EvaluationResult<ResolutionDetails<StructValue>> {
        let r = self.evaluate(flag_key, evaluation_context);
        if r.reason.is_error() {
            return Err(to_eval_error(&r.reason));
        }
        let obj = match &r.value {
            JsonValue::Object(map) => map.clone(),
            _ => return Err(type_mismatch_error("object")),
        };
        let v = json_object_to_struct(&obj);
        Ok(build_details(v, &r))
    }
}

fn build_details<T>(value: T, r: &EvalResult) -> ResolutionDetails<T> {
    let mut builder = ResolutionDetails::new(value);
    builder.reason = Some(map_reason(&r.reason));
    if !r.variant.is_empty() {
        builder.variant = Some(r.variant.clone());
    }
    builder
}

fn map_reason(reason: &Reason) -> EvaluationReason {
    match reason.kind.as_str() {
        Reason::TARGETING_MATCH => EvaluationReason::TargetingMatch,
        Reason::FALLTHROUGH => EvaluationReason::Default,
        Reason::DISABLED | Reason::ARCHIVED => EvaluationReason::Disabled,
        Reason::PREREQUISITE_CYCLE | Reason::ERROR => EvaluationReason::Error,
        other => EvaluationReason::Other(other.to_string()),
    }
}

fn to_eval_error(reason: &Reason) -> EvaluationError {
    let code_str = reason.error_code.as_deref().unwrap_or("GENERAL");
    let code = match code_str {
        "FLAG_NOT_FOUND" => EvaluationErrorCode::FlagNotFound,
        "PARSE_ERROR" => EvaluationErrorCode::ParseError,
        "TYPE_MISMATCH" => EvaluationErrorCode::TypeMismatch,
        "TARGETING_KEY_MISSING" => EvaluationErrorCode::TargetingKeyMissing,
        "INVALID_CONTEXT" => EvaluationErrorCode::InvalidContext,
        "PROVIDER_NOT_READY" | "NO_RULESET" | "NO_EVALUATOR" => {
            EvaluationErrorCode::ProviderNotReady
        }
        other => EvaluationErrorCode::General(other.to_string()),
    };
    EvaluationError::builder()
        .code(code)
        .message(format!("flagstone: {}", code_str))
        .build()
}

fn type_mismatch_error(expected: &str) -> EvaluationError {
    EvaluationError::builder()
        .code(EvaluationErrorCode::TypeMismatch)
        .message(format!("flagstone: expected {expected}"))
        .build()
}

/// Convert an OpenFeature [`EvaluationContext`] into a Flagstone
/// [`EvalContext`]. The targeting key (when present) is forwarded as `userId`.
fn of_context_to_flagstone(ctx: &EvaluationContext) -> EvalContext {
    let mut out = EvalContext::new();
    if let Some(key) = &ctx.targeting_key {
        if !key.is_empty() {
            out.insert("userId".into(), JsonValue::String(key.clone()));
        }
    }
    for (k, v) in &ctx.custom_fields {
        out.insert(k.clone(), of_field_to_json(v));
    }
    out
}

fn of_field_to_json(v: &EvaluationContextFieldValue) -> JsonValue {
    match v {
        EvaluationContextFieldValue::Bool(b) => JsonValue::Bool(*b),
        EvaluationContextFieldValue::Int(n) => JsonValue::from(*n),
        EvaluationContextFieldValue::Float(f) => serde_json::Number::from_f64(*f)
            .map(JsonValue::Number)
            .unwrap_or(JsonValue::Null),
        EvaluationContextFieldValue::String(s) => JsonValue::String(s.clone()),
        EvaluationContextFieldValue::DateTime(dt) => JsonValue::String(dt.to_string()),
        // Opaque structs: we drop them rather than guess at a JSON shape.
        EvaluationContextFieldValue::Struct(_) => JsonValue::Null,
    }
}

fn json_object_to_struct(map: &Map<String, JsonValue>) -> StructValue {
    let mut s = StructValue::default();
    for (k, v) in map {
        s.add_field(k.clone(), json_to_of_value(v));
    }
    s
}

fn json_to_of_value(v: &JsonValue) -> OfValue {
    match v {
        JsonValue::Null => OfValue::String(String::new()),
        JsonValue::Bool(b) => OfValue::Bool(*b),
        JsonValue::Number(n) => {
            if let Some(i) = n.as_i64() {
                OfValue::Int(i)
            } else if let Some(f) = n.as_f64() {
                OfValue::Float(f)
            } else {
                OfValue::String(n.to_string())
            }
        }
        JsonValue::String(s) => OfValue::String(s.clone()),
        JsonValue::Array(arr) => OfValue::Array(arr.iter().map(json_to_of_value).collect()),
        JsonValue::Object(o) => OfValue::Struct(json_object_to_struct(o)),
    }
}

/// Test-only re-exports of internal helpers so integration tests can pin the
/// reason-mapping table without going through a live client.
#[doc(hidden)]
pub mod test_helpers {
    use super::{map_reason, Reason};
    use open_feature::EvaluationReason;

    pub fn map_reason_for_test(r: &Reason) -> EvaluationReason {
        map_reason(r)
    }
}
