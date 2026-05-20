use std::sync::Arc;
use std::time::Duration;

use flagstone_sdk::{Client, ClientOptions, EvalContext};
use serde_json::json;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let opts = ClientOptions::new("flg_sk_REPLACE_ME")
        .base_url("http://localhost:8080")
        .poll_interval(Duration::from_secs(30));
    let client = Arc::new(Client::new(opts).map_err(|e| e.to_string())?);
    client.start().map_err(|e| e.to_string())?;

    let mut ctx: EvalContext = Default::default();
    ctx.insert("userId".into(), json!("u_42"));
    let v = client.bool_variation("checkout-v2", &ctx, false);
    println!("checkout-v2 = {v}");

    // Inspect the structured reason — same shape across every Flagstone SDK
    // and the server-side /sdk/v1/evaluate endpoint.
    let detail = client.evaluate("checkout-v2", &ctx);
    println!("reason kind={} rule_id={:?}", detail.reason.kind, detail.reason.rule_id);

    client.stop();
    Ok(())
}
