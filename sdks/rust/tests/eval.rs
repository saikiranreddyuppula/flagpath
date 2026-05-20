//! Integration test for the WASM evaluator. Skips cleanly when core.wasm is
//! missing OR when the artifact is the Go js/wasm fallback (`gojs` ABI). Only
//! a TinyGo WASI build is loadable from wasmtime.

use std::path::PathBuf;

fn wasm_path() -> Option<PathBuf> {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let p = manifest
        .parent()
        .map(|p| p.join("core-go/dist/core.wasm"))?;
    if p.exists() {
        Some(p)
    } else {
        None
    }
}

fn abi_of(path: &PathBuf) -> &'static str {
    let bytes = std::fs::read(path).unwrap_or_default();
    let head = &bytes[..bytes.len().min(8192)];
    if memmem(head, b"gojs") {
        "gojs"
    } else if memmem(head, b"wasi_snapshot_preview1") {
        "wasi"
    } else {
        "unknown"
    }
}

fn memmem(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|w| w == needle)
}

#[test]
fn evaluator_loads_when_wasm_present() {
    let Some(path) = wasm_path() else {
        eprintln!("skipping: core.wasm missing - run `make -C sdks/core-go wasm`");
        return;
    };
    let abi = abi_of(&path);
    if abi != "wasi" {
        eprintln!(
            "skipping: core.wasm uses the {abi} ABI; install TinyGo and rerun \
             `make -C sdks/core-go wasm` for a WASI build"
        );
        return;
    }
    let evaluator = flagstone_sdk::WasmEvaluator::from_path(&path);
    assert!(
        evaluator.is_ok(),
        "WASM should load when present: {:?}",
        evaluator.err()
    );
}

#[test]
fn client_construction_validates_api_key() {
    let bad = flagstone_sdk::Client::new(flagstone_sdk::ClientOptions::new("bogus"));
    assert!(bad.is_err());
    let good = flagstone_sdk::Client::new(flagstone_sdk::ClientOptions::new("flg_sk_abc"));
    assert!(good.is_ok());
}

#[test]
fn structured_reason_round_trip() {
    use flagstone_sdk::{EvalResult, Reason};
    // Canonical object form (the new shape produced by the WASM evaluator
    // and the Rust backend).
    let raw = r#"{"variant":"on","value":true,"reason":{"kind":"TARGETING_MATCH","rule_id":"r1"}}"#;
    let parsed: EvalResult = serde_json::from_str(raw).expect("decode object reason");
    assert_eq!(parsed.reason.kind, Reason::TARGETING_MATCH);
    assert_eq!(parsed.reason.rule_id.as_deref(), Some("r1"));

    // Legacy colon-string still decodes for backwards compatibility.
    let legacy = r#"{"variant":"on","value":true,"reason":"RULE_MATCH:r1"}"#;
    let parsed: EvalResult = serde_json::from_str(legacy).expect("decode legacy reason");
    assert_eq!(parsed.reason.kind, Reason::TARGETING_MATCH);
    assert_eq!(parsed.reason.rule_id.as_deref(), Some("r1"));

    let legacy_default = r#"{"variant":"off","value":false,"reason":"DEFAULT"}"#;
    let parsed: EvalResult =
        serde_json::from_str(legacy_default).expect("decode legacy DEFAULT reason");
    assert_eq!(parsed.reason.kind, Reason::FALLTHROUGH);
}
