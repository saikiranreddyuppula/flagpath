//! Demonstrates wiring the Flagstone SDK behind an OpenFeature client.
//!
//! Build & run with:
//!
//! ```bash
//! cargo run --example openfeature --features openfeature
//! ```
//!
//! Requires a running Flagstone backend at `BASE_URL` and a built
//! `core.wasm` (`make -C sdks/core-go wasm`).

use std::env;
use std::sync::Arc;
use std::time::Duration;

use flagstone_sdk::openfeature::FlagstoneProvider;
use flagstone_sdk::{Client, ClientOptions};
use open_feature::{EvaluationContext, OpenFeature};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let api_key = env::var("FLAGSTONE_API_KEY").unwrap_or_else(|_| "flg_sk_demo".into());
    let base_url = env::var("FLAGSTONE_BASE_URL").unwrap_or_else(|_| "http://localhost:8080".into());

    let opts = ClientOptions::new(api_key)
        .base_url(base_url)
        .poll_interval(Duration::from_secs(30));
    let client = Arc::new(Client::new(opts)?);
    client.start()?;

    let mut api = OpenFeature::singleton_mut().await;
    api.set_provider(FlagstoneProvider::new(Arc::clone(&client))).await;
    drop(api);

    let api = OpenFeature::singleton().await;
    let of_client = api.create_client();
    let ctx = EvaluationContext::default()
        .with_targeting_key("u_42")
        .with_custom_field("plan", "enterprise");

    let on = of_client
        .get_bool_value("checkout-v2", Some(&ctx), None)
        .await
        .unwrap_or(false);
    println!("checkout-v2 = {on}");
    Ok(())
}
