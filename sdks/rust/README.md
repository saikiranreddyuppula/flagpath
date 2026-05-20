# flagstone-sdk (Rust)

Rust SDK for [Flagstone](../../) feature flags. Loads the canonical evaluator
(`core.wasm`) via [`wasmtime`](https://wasmtime.dev) and evaluates locally.

## Install

```toml
[dependencies]
flagstone-sdk = "0.1"
```

## Usage

```rust
use std::sync::Arc;
use std::time::Duration;
use flagstone_sdk::{Client, ClientOptions, EvalContext};
use serde_json::json;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let opts = ClientOptions::new("flg_sk_...")
        .base_url("http://localhost:8080")
        .wasm_path("./core.wasm")
        .poll_interval(Duration::from_secs(30));
    let client = Arc::new(Client::new(opts).unwrap());
    client.start().unwrap();
    let mut ctx: EvalContext = Default::default();
    ctx.insert("userId".into(), json!("u_42"));
    let v = client.bool_variation("checkout-v2", &ctx, false);
    println!("{v}");

    // Inspect the structured reason — same shape across every Flagstone SDK
    // and the server-side /sdk/v1/evaluate endpoint.
    let detail = client.evaluate("checkout-v2", &ctx);
    println!("kind={} rule_id={:?}", detail.reason.kind, detail.reason.rule_id);
    // => kind=TARGETING_MATCH rule_id=Some("r1")
    //    or kind=FALLTHROUGH / DISABLED / PREREQUISITE_FAILED / ERROR

    client.stop();
    Ok(())
}
```

## OpenFeature

A first-party provider against the official
[`open-feature`](https://crates.io/crates/open-feature) crate ships behind the
`openfeature` cargo feature (pinned to `=0.2.5` so the SDK keeps its
`rust-version = "1.77"` MSRV; bump to `0.3` once we raise MSRV to `1.80`).

```toml
[dependencies]
flagstone-sdk = { version = "0.1", features = ["openfeature"] }
open-feature  = "=0.2.5"
tokio         = { version = "1", features = ["macros", "rt-multi-thread"] }
```

```rust,ignore
use std::sync::Arc;
use flagstone_sdk::{Client, ClientOptions};
use flagstone_sdk::openfeature::FlagstoneProvider;
use open_feature::{EvaluationContext, OpenFeature};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = Arc::new(Client::new(ClientOptions::new("flg_sk_..."))?);
    client.start()?;

    let mut api = OpenFeature::singleton_mut().await;
    api.set_provider(FlagstoneProvider::new(Arc::clone(&client))).await;
    drop(api);

    let api = OpenFeature::singleton().await;
    let of = api.create_client();
    let on = of
        .get_bool_value(
            "checkout-v2",
            Some(&EvaluationContext::default().with_targeting_key("u_42")),
            None,
        )
        .await
        .unwrap_or(false);
    println!("{on}");
    Ok(())
}
```

Reason mapping (Flagstone -> OpenFeature `EvaluationReason`):
`TARGETING_MATCH` -> `TargetingMatch`,
`FALLTHROUGH` -> `Default`,
`DISABLED` / `ARCHIVED` -> `Disabled`,
`PREREQUISITE_FAILED` -> `Other("PREREQUISITE_FAILED")`,
`PREREQUISITE_CYCLE` / `ERROR` -> `Error` (with the structured `error_code`
surfaced as the `EvaluationErrorCode`).

## Tests

```bash
cargo test
```

Tests skip with a friendly stderr message if `sdks/core-go/dist/core.wasm` has
not been built (`make -C sdks/core-go wasm`).
