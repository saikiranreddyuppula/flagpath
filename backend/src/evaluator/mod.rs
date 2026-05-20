//! Pure-Rust deterministic flag evaluator.
//!
//! This implementation is the source of truth for native server-side
//! evaluation. It MUST stay logically equivalent to the Go SDK evaluator at
//! `sdks/go/internal/eval/`. The bucketing algorithm in `bucket.rs` is the
//! load-bearing equivalence point — both implementations must produce the
//! same `MurmurHash3_x86_32(flagKey + ":" + bucketValue, seed=0) % 10000`.
//!
//! See API.md §12.2 for the reason vocabulary.

pub mod bucket;
pub mod rules;
pub mod types;

use std::collections::HashMap;

use serde_json::Value as Json;

pub use types::{
    Condition, EvalContext, EvalFlag, EvalFlagState, EvalReason, EvalResult, EvalSegment,
    Prerequisite, Rollout, Rule,
};

/// Stateless façade. Construct via `Evaluator` and call `evaluate_flag` for
/// each flag eval.
pub struct Evaluator;

impl Evaluator {
    /// Evaluate `flag` against `ctx` using the env-scoped `flag_state`.
    /// Other flags in the project are needed to resolve prerequisites;
    /// segments are needed to resolve `inSegment` / `attribute:"segment"`
    /// conditions.
    pub fn evaluate_flag(
        flag: &EvalFlag,
        flag_state: &EvalFlagState,
        ctx: &EvalContext,
        flags: &HashMap<String, (EvalFlag, EvalFlagState)>,
        segments: &HashMap<String, EvalSegment>,
    ) -> EvalResult {
        let mut seen = Vec::with_capacity(4);
        Self::eval_inner(flag, flag_state, ctx, flags, segments, &mut seen)
    }

    fn eval_inner(
        flag: &EvalFlag,
        flag_state: &EvalFlagState,
        ctx: &EvalContext,
        flags: &HashMap<String, (EvalFlag, EvalFlagState)>,
        segments: &HashMap<String, EvalSegment>,
        seen: &mut Vec<String>,
    ) -> EvalResult {
        // Cycle guard for prerequisite chains.
        if seen.iter().any(|k| k == &flag.key) {
            return Self::default_result(flag, flag_state, EvalReason::error("PREREQUISITE_CYCLE"));
        }

        // 1. Archived flags fall straight to default.
        if flag.archived {
            return Self::variant_result(flag, &flag.default_variant, EvalReason::kind("ARCHIVED"));
        }

        // 2. Disabled state.
        if !flag_state.enabled {
            let v = flag_state
                .default_variant_override
                .clone()
                .unwrap_or_else(|| flag.default_variant.clone());
            return Self::variant_result(flag, &v, EvalReason::kind("DISABLED"));
        }

        // 3. Prerequisites — recurse with a `seen` guard.
        seen.push(flag.key.clone());
        for prereq in &flag.prerequisites {
            let entry = match flags.get(&prereq.flag_key) {
                Some(e) => e,
                None => {
                    seen.pop();
                    return Self::default_result(
                        flag,
                        flag_state,
                        EvalReason::prereq(prereq.flag_key.clone(), prereq.variant.clone()),
                    );
                }
            };
            let pre_result = Self::eval_inner(&entry.0, &entry.1, ctx, flags, segments, seen);
            if pre_result.variant != prereq.variant {
                seen.pop();
                return Self::default_result(
                    flag,
                    flag_state,
                    EvalReason::prereq(prereq.flag_key.clone(), prereq.variant.clone()),
                );
            }
        }
        seen.pop();

        // 4. Targeting rules in declared order.
        for rule in &flag_state.rules {
            let mut seg_seen: Vec<String> = Vec::new();
            let all_match = rule
                .conditions
                .iter()
                .all(|c| rules::eval_condition(c, ctx, segments, &mut seg_seen));
            if !all_match {
                continue;
            }
            return Self::apply_rollout(flag, rule, ctx);
        }

        // 5. No rule matched → FALLTHROUGH (the flag is enabled but every
        // targeting rule failed; we serve the flag's default variant or its
        // env-scoped override). FALLTHROUGH is the LaunchDarkly-canonical
        // term — see SPEC.md §F-65 / API.md reason vocabulary.
        let v = flag_state
            .default_variant_override
            .clone()
            .unwrap_or_else(|| flag.default_variant.clone());
        Self::variant_result(flag, &v, EvalReason::kind("FALLTHROUGH"))
    }

    fn apply_rollout(flag: &EvalFlag, rule: &Rule, ctx: &EvalContext) -> EvalResult {
        if let Some(v) = &rule.rollout.variant {
            return Self::variant_result(flag, v, EvalReason::rule(rule.id.clone()));
        }
        if let Some(weights) = &rule.rollout.weights {
            let bucket_attr = rule.rollout.bucket_by.as_deref().unwrap_or("userId");
            let bucket_value = ctx
                .get(bucket_attr)
                .map(json_to_bucket_string)
                .unwrap_or_default();
            let bucket = bucket::bucket_for(&flag.key, &bucket_value);

            let mut cum: u64 = 0;
            for (variant, weight) in weights {
                cum += (*weight as u64) * 100;
                if (bucket as u64) < cum {
                    return Self::variant_result(flag, variant, EvalReason::rule(rule.id.clone()));
                }
            }
            // Floating-point/rounding fallback: serve the last weighted variant.
            if let Some((last_variant, _)) = weights.last() {
                return Self::variant_result(
                    flag,
                    last_variant,
                    EvalReason::rule(rule.id.clone()),
                );
            }
        }
        // Malformed rollout — fall back to flag default.
        Self::variant_result(
            flag,
            &flag.default_variant,
            EvalReason::error("INVALID_ROLLOUT"),
        )
    }

    fn variant_result(flag: &EvalFlag, variant: &str, reason: EvalReason) -> EvalResult {
        let value = flag
            .variants
            .get(variant)
            .cloned()
            .unwrap_or(Json::Null);
        EvalResult {
            variant: variant.to_string(),
            value,
            reason,
        }
    }

    fn default_result(flag: &EvalFlag, state: &EvalFlagState, reason: EvalReason) -> EvalResult {
        let v = state
            .default_variant_override
            .clone()
            .unwrap_or_else(|| flag.default_variant.clone());
        Self::variant_result(flag, &v, reason)
    }
}

fn json_to_bucket_string(v: &Json) -> String {
    match v {
        Json::String(s) => s.clone(),
        Json::Number(n) => n.to_string(),
        Json::Bool(b) => b.to_string(),
        Json::Null => String::new(),
        _ => v.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn make_bool_flag(key: &str) -> EvalFlag {
        let mut variants = serde_json::Map::new();
        variants.insert("on".into(), json!(true));
        variants.insert("off".into(), json!(false));
        EvalFlag {
            key: key.into(),
            kind: "bool".into(),
            variants,
            default_variant: "off".into(),
            archived: false,
            prerequisites: vec![],
        }
    }

    #[test]
    fn simple_boolean_toggle() {
        let flag = make_bool_flag("checkout-v2");
        let state = EvalFlagState {
            enabled: true,
            default_variant_override: None,
            rules: vec![],
        };
        let ctx = EvalContext::default();
        let r = Evaluator::evaluate_flag(&flag, &state, &ctx, &HashMap::new(), &HashMap::new());
        assert_eq!(r.variant, "off");
        assert_eq!(r.reason.kind, "FALLTHROUGH");

        // Disabled flag uses default_variant.
        let off_state = EvalFlagState {
            enabled: false,
            default_variant_override: None,
            rules: vec![],
        };
        let r2 = Evaluator::evaluate_flag(&flag, &off_state, &ctx, &HashMap::new(), &HashMap::new());
        assert_eq!(r2.variant, "off");
        assert_eq!(r2.reason.kind, "DISABLED");
    }

    #[test]
    fn percentage_rollout_is_deterministic_and_distributes() {
        let flag = make_bool_flag("checkout-v2");
        let state = EvalFlagState {
            enabled: true,
            default_variant_override: None,
            rules: vec![Rule {
                id: "r-rollout".into(),
                description: None,
                conditions: vec![],
                rollout: Rollout {
                    variant: None,
                    weights: Some(vec![("on".into(), 50), ("off".into(), 50)]),
                    bucket_by: Some("userId".into()),
                },
            }],
        };

        // Determinism: same userId always evaluates to the same variant.
        let ctx = EvalContext::default().with("userId", json!("user-42"));
        let a =
            Evaluator::evaluate_flag(&flag, &state, &ctx, &HashMap::new(), &HashMap::new());
        let b =
            Evaluator::evaluate_flag(&flag, &state, &ctx, &HashMap::new(), &HashMap::new());
        assert_eq!(a, b);
        assert_eq!(a.reason.rule_id.as_deref(), Some("r-rollout"));

        // Distribution: roughly half should land in `on` over many users.
        let mut on_count = 0;
        for i in 0..1000 {
            let c = EvalContext::default().with("userId", json!(format!("user-{i}")));
            let r = Evaluator::evaluate_flag(&flag, &state, &c, &HashMap::new(), &HashMap::new());
            if r.variant == "on" {
                on_count += 1;
            }
        }
        // Generous tolerance — only sanity-check the bucketing isn't broken.
        assert!(
            on_count > 400 && on_count < 600,
            "expected ~500/1000 'on', got {on_count}"
        );
    }

    #[test]
    fn segment_match_rule() {
        let mut segs = HashMap::new();
        segs.insert(
            "enterprise".to_string(),
            EvalSegment {
                key: "enterprise".into(),
                conditions: vec![Condition {
                    attribute: "plan".into(),
                    op: "in".into(),
                    values: vec![json!("enterprise"), json!("pro")],
                }],
            },
        );

        let flag = make_bool_flag("checkout-v2");
        let state = EvalFlagState {
            enabled: true,
            default_variant_override: None,
            rules: vec![Rule {
                id: "seg-rule".into(),
                description: None,
                conditions: vec![Condition {
                    attribute: "segment".into(),
                    op: "in".into(),
                    values: vec![json!("enterprise")],
                }],
                rollout: Rollout {
                    variant: Some("on".into()),
                    weights: None,
                    bucket_by: None,
                },
            }],
        };

        let ctx = EvalContext::default().with("plan", json!("enterprise"));
        let r = Evaluator::evaluate_flag(&flag, &state, &ctx, &HashMap::new(), &segs);
        assert_eq!(r.variant, "on");
        assert_eq!(r.reason.kind, "TARGETING_MATCH");
    }

    #[test]
    fn prerequisite_failure_short_circuits() {
        let mut prereq_flag = make_bool_flag("billing-v2");
        prereq_flag.default_variant = "off".into();
        let prereq_state = EvalFlagState {
            enabled: true,
            default_variant_override: None,
            rules: vec![],
        };

        let mut flags = HashMap::new();
        flags.insert("billing-v2".to_string(), (prereq_flag, prereq_state));

        let mut flag = make_bool_flag("checkout-v2");
        flag.prerequisites = vec![Prerequisite {
            flag_key: "billing-v2".into(),
            variant: "on".into(),
        }];
        let state = EvalFlagState {
            enabled: true,
            default_variant_override: Some("off".into()),
            rules: vec![Rule {
                id: "always-on".into(),
                description: None,
                conditions: vec![],
                rollout: Rollout {
                    variant: Some("on".into()),
                    weights: None,
                    bucket_by: None,
                },
            }],
        };

        let r = Evaluator::evaluate_flag(
            &flag,
            &state,
            &EvalContext::default(),
            &flags,
            &HashMap::new(),
        );
        assert_eq!(r.variant, "off");
        assert_eq!(r.reason.kind, "PREREQUISITE_FAILED");
        assert_eq!(r.reason.prerequisite_flag.as_deref(), Some("billing-v2"));
    }
}
