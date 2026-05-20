use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct Ruleset {
    #[serde(default)]
    pub etag: Option<String>,
    #[serde(default)]
    pub flags: Vec<Value>,
    #[serde(default)]
    pub segments: Vec<Value>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

/// Structured evaluation reason. Wire shape matches the Rust backend
/// evaluator at `backend/src/evaluator/types.rs` and every other Flagstone
/// SDK so consumers see the same JSON regardless of evaluation path.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct Reason {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rule_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prerequisite_flag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prerequisite_variant: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
}

impl Reason {
    pub const TARGETING_MATCH: &'static str = "TARGETING_MATCH";
    pub const FALLTHROUGH: &'static str = "FALLTHROUGH";
    pub const DISABLED: &'static str = "DISABLED";
    pub const ARCHIVED: &'static str = "ARCHIVED";
    pub const PREREQUISITE_FAILED: &'static str = "PREREQUISITE_FAILED";
    pub const PREREQUISITE_CYCLE: &'static str = "PREREQUISITE_CYCLE";
    pub const ERROR: &'static str = "ERROR";

    pub fn of(kind: impl Into<String>) -> Self {
        Self {
            kind: kind.into(),
            ..Default::default()
        }
    }

    pub fn rule(rule_id: impl Into<String>) -> Self {
        Self {
            kind: Self::TARGETING_MATCH.into(),
            rule_id: Some(rule_id.into()),
            ..Default::default()
        }
    }

    pub fn prereq(flag: impl Into<String>, variant: impl Into<String>) -> Self {
        Self {
            kind: Self::PREREQUISITE_FAILED.into(),
            prerequisite_flag: Some(flag.into()),
            prerequisite_variant: Some(variant.into()),
            ..Default::default()
        }
    }

    pub fn error(code: impl Into<String>) -> Self {
        Self {
            kind: Self::ERROR.into(),
            error_code: Some(code.into()),
            ..Default::default()
        }
    }

    pub fn is_error(&self) -> bool {
        self.kind == Self::ERROR
    }
}

/// Custom deserializer accepts both the canonical object form and the legacy
/// colon-string form (`"RULE_MATCH:r1"`) for graceful upgrades from older
/// WASM builds.
fn deserialize_reason<'de, D>(d: D) -> Result<Reason, D::Error>
where
    D: serde::Deserializer<'de>,
{
    use serde::de::Error;
    let v: Value = Value::deserialize(d)?;
    Ok(reason_from_value(v).map_err(D::Error::custom)?)
}

fn reason_from_value(v: Value) -> Result<Reason, String> {
    match v {
        Value::Object(_) => serde_json::from_value(v).map_err(|e| e.to_string()),
        Value::String(s) => Ok(parse_legacy_reason(&s)),
        Value::Null => Ok(Reason::error("UNKNOWN")),
        _ => Err(format!("unexpected reason JSON shape: {v}")),
    }
}

fn parse_legacy_reason(s: &str) -> Reason {
    let (head, tail) = match s.find(':') {
        Some(idx) => (&s[..idx], &s[idx + 1..]),
        None => (s, ""),
    };
    match head {
        "RULE_MATCH" | "TARGETING_MATCH" => {
            if tail.is_empty() {
                Reason::of(Reason::TARGETING_MATCH)
            } else {
                Reason::rule(tail.to_string())
            }
        }
        "DEFAULT" | "FALLTHROUGH" => Reason::of(Reason::FALLTHROUGH),
        "PREREQUISITE_FAILED" => Reason {
            kind: Reason::PREREQUISITE_FAILED.into(),
            prerequisite_flag: if tail.is_empty() {
                None
            } else {
                Some(tail.into())
            },
            ..Default::default()
        },
        "FLAG_NOT_FOUND" => Reason::error("FLAG_NOT_FOUND"),
        "ERROR" => {
            if tail.is_empty() {
                Reason::of(Reason::ERROR)
            } else {
                Reason::error(tail.to_string())
            }
        }
        other => Reason::of(other.to_string()),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalResult {
    #[serde(default)]
    pub variant: String,
    #[serde(default)]
    pub value: Value,
    #[serde(default, deserialize_with = "deserialize_reason")]
    pub reason: Reason,
    #[serde(default)]
    pub flag_version: Option<i64>,
}

pub type EvalContext = BTreeMap<String, Value>;

#[derive(Debug, Clone, Serialize)]
pub(crate) struct EvalRequest<'a> {
    pub ruleset: &'a Ruleset,
    pub flag_key: &'a str,
    pub context: &'a EvalContext,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct AnalyticsEvent {
    #[serde(rename = "flagKey")]
    pub flag_key: String,
    pub variant: String,
    pub ts: String,
}
