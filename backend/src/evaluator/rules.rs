use std::collections::HashMap;

use regex::Regex;
use serde_json::Value as Json;

use super::types::{Condition, EvalContext, EvalSegment};

/// Evaluate one condition against the context. Returns `true` if the
/// condition matches. Unknown operators / mismatched value types yield
/// `false` (a missing or wrong-typed attribute simply does not match).
pub fn eval_condition(
    cond: &Condition,
    ctx: &EvalContext,
    segments: &HashMap<String, EvalSegment>,
    seen_segments: &mut Vec<String>,
) -> bool {
    if cond.attribute == "segment" {
        return cond.values.iter().any(|v| match v.as_str() {
            Some(seg_key) => match_segment(seg_key, ctx, segments, seen_segments),
            None => false,
        });
    }

    let attr = ctx.get(&cond.attribute);

    match cond.op.as_str() {
        "in" => attr.is_some_and(|a| cond.values.iter().any(|v| json_eq(a, v))),
        "notIn" => attr
            .map(|a| !cond.values.iter().any(|v| json_eq(a, v)))
            .unwrap_or(true),
        "equals" => match (attr, cond.values.first()) {
            (Some(a), Some(b)) => json_eq(a, b),
            _ => false,
        },
        "notEquals" => match (attr, cond.values.first()) {
            (Some(a), Some(b)) => !json_eq(a, b),
            (None, _) => true,
            _ => false,
        },
        "contains" => string_op(attr, &cond.values, |a, b| a.contains(b)),
        "notContains" => match (attr.and_then(Json::as_str), cond.values.first()) {
            (Some(a), Some(b)) => !b.as_str().map(|bs| a.contains(bs)).unwrap_or(false),
            _ => true,
        },
        "startsWith" => string_op(attr, &cond.values, |a, b| a.starts_with(b)),
        "endsWith" => string_op(attr, &cond.values, |a, b| a.ends_with(b)),
        "matches" => match (attr.and_then(Json::as_str), cond.values.first().and_then(Json::as_str)) {
            (Some(a), Some(p)) => Regex::new(p).map(|r| r.is_match(a)).unwrap_or(false),
            _ => false,
        },
        "gt" => num_compare(attr, &cond.values, |a, b| a > b),
        "gte" => num_compare(attr, &cond.values, |a, b| a >= b),
        "lt" => num_compare(attr, &cond.values, |a, b| a < b),
        "lte" => num_compare(attr, &cond.values, |a, b| a <= b),
        "before" => time_compare(attr, &cond.values, |a, b| a < b),
        "after" => time_compare(attr, &cond.values, |a, b| a > b),
        "semverGt" => semver_compare(attr, &cond.values, std::cmp::Ordering::Greater),
        "semverLt" => semver_compare(attr, &cond.values, std::cmp::Ordering::Less),
        "semverEq" => semver_compare(attr, &cond.values, std::cmp::Ordering::Equal),
        _ => false,
    }
}

fn json_eq(a: &Json, b: &Json) -> bool {
    match (a, b) {
        (Json::String(x), Json::String(y)) => x == y,
        (Json::Bool(x), Json::Bool(y)) => x == y,
        (Json::Number(x), Json::Number(y)) => match (x.as_f64(), y.as_f64()) {
            (Some(xf), Some(yf)) => xf == yf,
            _ => x == y,
        },
        (Json::Null, Json::Null) => true,
        // Mild coercion: string vs number "42" == 42 — useful in practice.
        (Json::String(s), Json::Number(n)) | (Json::Number(n), Json::String(s)) => {
            s.parse::<f64>().ok() == n.as_f64()
        }
        _ => a == b,
    }
}

fn string_op(
    attr: Option<&Json>,
    values: &[Json],
    f: impl Fn(&str, &str) -> bool,
) -> bool {
    let a = match attr.and_then(Json::as_str) {
        Some(s) => s,
        None => return false,
    };
    values.iter().any(|v| match v.as_str() {
        Some(s) => f(a, s),
        None => false,
    })
}

fn num_compare(attr: Option<&Json>, values: &[Json], cmp: impl Fn(f64, f64) -> bool) -> bool {
    let a = match attr.and_then(json_as_num) {
        Some(n) => n,
        None => return false,
    };
    values
        .first()
        .and_then(json_as_num)
        .map(|b| cmp(a, b))
        .unwrap_or(false)
}

fn json_as_num(v: &Json) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(n);
    }
    v.as_str().and_then(|s| s.parse::<f64>().ok())
}

fn time_compare(
    attr: Option<&Json>,
    values: &[Json],
    cmp: impl Fn(chrono::DateTime<chrono::Utc>, chrono::DateTime<chrono::Utc>) -> bool,
) -> bool {
    let parse = |v: &Json| {
        v.as_str()
            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&chrono::Utc))
    };
    match (attr.and_then(parse), values.first().and_then(parse)) {
        (Some(a), Some(b)) => cmp(a, b),
        _ => false,
    }
}

fn semver_compare(
    attr: Option<&Json>,
    values: &[Json],
    want: std::cmp::Ordering,
) -> bool {
    let a = attr.and_then(Json::as_str).and_then(parse_semver);
    let b = values.first().and_then(Json::as_str).and_then(parse_semver);
    match (a, b) {
        (Some(x), Some(y)) => x.cmp(&y) == want,
        _ => false,
    }
}

/// Tiny structural semver — major/minor/patch only. Pre-release suffixes
/// after `-` are compared lexicographically as a tiebreaker. Sufficient for
/// targeting; not a general-purpose semver crate substitute.
fn parse_semver(s: &str) -> Option<(u64, u64, u64, String)> {
    let s = s.trim_start_matches('v');
    let (core, pre) = match s.find('-') {
        Some(i) => (&s[..i], s[i + 1..].to_string()),
        None => (s, String::new()),
    };
    let core = core.split('+').next().unwrap_or(core);
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch, pre))
}

fn match_segment(
    key: &str,
    ctx: &EvalContext,
    segments: &HashMap<String, EvalSegment>,
    seen: &mut Vec<String>,
) -> bool {
    if seen.iter().any(|s| s == key) {
        return false; // cycle guard
    }
    let seg = match segments.get(key) {
        Some(s) => s,
        None => return false,
    };
    seen.push(key.to_string());
    let ok = seg
        .conditions
        .iter()
        .all(|c| eval_condition(c, ctx, segments, seen));
    seen.pop();
    ok
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ctx_with(k: &str, v: Json) -> EvalContext {
        let mut c = EvalContext::default();
        c.attrs.insert(k.into(), v);
        c
    }

    #[test]
    fn op_in_string_match() {
        let cond = Condition {
            attribute: "plan".into(),
            op: "in".into(),
            values: vec![json!("enterprise"), json!("pro")],
        };
        let ctx = ctx_with("plan", json!("pro"));
        let segs = HashMap::new();
        let mut seen = vec![];
        assert!(eval_condition(&cond, &ctx, &segs, &mut seen));
    }

    #[test]
    fn op_ends_with() {
        let cond = Condition {
            attribute: "email".into(),
            op: "endsWith".into(),
            values: vec![json!("@acme.com")],
        };
        let ctx = ctx_with("email", json!("dana@acme.com"));
        let segs = HashMap::new();
        let mut seen = vec![];
        assert!(eval_condition(&cond, &ctx, &segs, &mut seen));
    }

    #[test]
    fn op_gt_numeric() {
        let cond = Condition {
            attribute: "age".into(),
            op: "gt".into(),
            values: vec![json!(18)],
        };
        assert!(eval_condition(
            &cond,
            &ctx_with("age", json!(21)),
            &HashMap::new(),
            &mut vec![]
        ));
        assert!(!eval_condition(
            &cond,
            &ctx_with("age", json!(15)),
            &HashMap::new(),
            &mut vec![]
        ));
    }

    #[test]
    fn op_semver_gt() {
        let cond = Condition {
            attribute: "version".into(),
            op: "semverGt".into(),
            values: vec![json!("1.2.3")],
        };
        assert!(eval_condition(
            &cond,
            &ctx_with("version", json!("1.10.0")),
            &HashMap::new(),
            &mut vec![]
        ));
    }

    #[test]
    fn op_in_segment() {
        let mut segs = HashMap::new();
        segs.insert(
            "enterprise".to_string(),
            EvalSegment {
                key: "enterprise".into(),
                conditions: vec![Condition {
                    attribute: "plan".into(),
                    op: "in".into(),
                    values: vec![json!("enterprise")],
                }],
            },
        );
        let cond = Condition {
            attribute: "segment".into(),
            op: "in".into(),
            values: vec![json!("enterprise")],
        };
        let ctx = ctx_with("plan", json!("enterprise"));
        let mut seen = vec![];
        assert!(eval_condition(&cond, &ctx, &segs, &mut seen));
    }
}
