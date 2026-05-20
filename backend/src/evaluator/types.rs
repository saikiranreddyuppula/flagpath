use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Evaluation context — the runtime attributes about the entity (typically a
/// user) being evaluated. All values are JSON to support strings/numbers/bools.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EvalContext {
    #[serde(flatten)]
    pub attrs: BTreeMap<String, serde_json::Value>,
}

impl EvalContext {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with(mut self, k: impl Into<String>, v: impl Into<serde_json::Value>) -> Self {
        self.attrs.insert(k.into(), v.into());
        self
    }

    pub fn get(&self, key: &str) -> Option<&serde_json::Value> {
        self.attrs.get(key)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EvalResult {
    pub variant: String,
    pub value: serde_json::Value,
    pub reason: EvalReason,
}

/// Structured reason returned alongside every evaluation. The string `kind`
/// matches the SDK reason vocabulary documented in API.md §12.2.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EvalReason {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prerequisite_flag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prerequisite_variant: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
}

impl EvalReason {
    pub fn kind(k: &str) -> Self {
        Self {
            kind: k.into(),
            rule_id: None,
            prerequisite_flag: None,
            prerequisite_variant: None,
            error_code: None,
        }
    }
    pub fn rule(rule_id: impl Into<String>) -> Self {
        Self {
            kind: "TARGETING_MATCH".into(),
            rule_id: Some(rule_id.into()),
            prerequisite_flag: None,
            prerequisite_variant: None,
            error_code: None,
        }
    }
    pub fn prereq(flag: impl Into<String>, variant: impl Into<String>) -> Self {
        Self {
            kind: "PREREQUISITE_FAILED".into(),
            rule_id: None,
            prerequisite_flag: Some(flag.into()),
            prerequisite_variant: Some(variant.into()),
            error_code: None,
        }
    }
    pub fn error(code: &str) -> Self {
        Self {
            kind: "ERROR".into(),
            rule_id: None,
            prerequisite_flag: None,
            prerequisite_variant: None,
            error_code: Some(code.into()),
        }
    }
}

/// Self-contained flag definition shape used by the evaluator. Decoupled from
/// the DB models so the evaluator can be exercised from unit tests and reused
/// when serving the SDK config payload.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalFlag {
    pub key: String,
    pub kind: String,
    pub variants: serde_json::Map<String, serde_json::Value>,
    pub default_variant: String,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub prerequisites: Vec<Prerequisite>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Prerequisite {
    pub flag_key: String,
    pub variant: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalFlagState {
    pub enabled: bool,
    #[serde(default)]
    pub default_variant_override: Option<String>,
    #[serde(default)]
    pub rules: Vec<Rule>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rule {
    pub id: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub conditions: Vec<Condition>,
    pub rollout: Rollout,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Condition {
    pub attribute: String,
    pub op: String,
    #[serde(default)]
    pub values: Vec<serde_json::Value>,
}

/// Either a single-variant rollout OR a weighted rollout. We accept both
/// shapes flatly to match the `rollout` JSON in API.md §5.7.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rollout {
    #[serde(default)]
    pub variant: Option<String>,
    #[serde(default)]
    pub weights: Option<Vec<(String, u32)>>,
    #[serde(default, rename = "bucketBy")]
    pub bucket_by: Option<String>,
}

impl Rollout {
    pub fn parse(value: &serde_json::Value) -> anyhow::Result<Self> {
        let obj = value
            .as_object()
            .ok_or_else(|| anyhow::anyhow!("rollout must be an object"))?;
        let variant = obj.get("variant").and_then(|v| v.as_str()).map(String::from);
        let bucket_by = obj
            .get("bucketBy")
            .and_then(|v| v.as_str())
            .map(String::from);
        let weights = match obj.get("weights") {
            None => None,
            Some(w) => {
                let map = w
                    .as_object()
                    .ok_or_else(|| anyhow::anyhow!("rollout.weights must be an object"))?;
                let mut pairs = Vec::with_capacity(map.len());
                for (k, v) in map.iter() {
                    let n = v
                        .as_u64()
                        .ok_or_else(|| anyhow::anyhow!("weight must be u64"))?;
                    pairs.push((k.clone(), n as u32));
                }
                Some(pairs)
            }
        };
        Ok(Self {
            variant,
            weights,
            bucket_by,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalSegment {
    pub key: String,
    #[serde(default)]
    pub conditions: Vec<Condition>,
}
