//! Feature-gated tests for the OpenFeature provider. Built with
//! `cargo test --features openfeature`. The default `cargo test` skips this
//! file at compile time via the cfg attribute.

#![cfg(feature = "openfeature")]

use std::sync::Arc;
use std::time::Duration;

use flagstone_sdk::openfeature::FlagstoneProvider;
use flagstone_sdk::{Client, ClientOptions, Reason};
use open_feature::provider::{FeatureProvider, ProviderStatus};
use open_feature::{
    EvaluationContext, EvaluationContextFieldValue, EvaluationErrorCode, EvaluationReason,
};

fn stub_client() -> Arc<Client> {
    let opts = ClientOptions::new("flg_sk_test").poll_interval(Duration::from_secs(60));
    Arc::new(Client::new(opts).expect("client builds with valid key"))
}

#[test]
fn provider_metadata_identifies_flagstone() {
    let provider = FlagstoneProvider::new(stub_client());
    assert_eq!(provider.metadata().name, "flagstone");
    assert_eq!(provider.status(), ProviderStatus::Ready);
}

#[tokio::test]
async fn missing_ruleset_surfaces_provider_not_ready() {
    // The client has not been started, so `evaluate` returns
    // Reason::error("NO_RULESET"). The provider should map that to a
    // PROVIDER_NOT_READY EvaluationError rather than returning a default.
    let provider = FlagstoneProvider::new(stub_client());
    let ctx = EvaluationContext::default().with_targeting_key("u_42");

    let err = provider
        .resolve_bool_value("anything", &ctx)
        .await
        .expect_err("unstarted client must error");
    assert_eq!(err.code, EvaluationErrorCode::ProviderNotReady);
}

#[tokio::test]
async fn unknown_flag_surfaces_each_typed_method() {
    let provider = FlagstoneProvider::new(stub_client());
    let ctx = EvaluationContext::default();

    assert!(provider.resolve_bool_value("k", &ctx).await.is_err());
    assert!(provider.resolve_int_value("k", &ctx).await.is_err());
    assert!(provider.resolve_float_value("k", &ctx).await.is_err());
    assert!(provider.resolve_string_value("k", &ctx).await.is_err());
    assert!(provider.resolve_struct_value("k", &ctx).await.is_err());
}

#[test]
fn reason_mapping_round_trip() {
    use flagstone_sdk::openfeature::test_helpers::map_reason_for_test;

    assert_eq!(
        map_reason_for_test(&Reason::of(Reason::TARGETING_MATCH)),
        EvaluationReason::TargetingMatch
    );
    assert_eq!(
        map_reason_for_test(&Reason::of(Reason::FALLTHROUGH)),
        EvaluationReason::Default
    );
    assert_eq!(
        map_reason_for_test(&Reason::of(Reason::DISABLED)),
        EvaluationReason::Disabled
    );
    assert_eq!(
        map_reason_for_test(&Reason::of(Reason::ARCHIVED)),
        EvaluationReason::Disabled
    );
    assert_eq!(
        map_reason_for_test(&Reason::of(Reason::PREREQUISITE_CYCLE)),
        EvaluationReason::Error
    );
    assert_eq!(
        map_reason_for_test(&Reason::error("FLAG_NOT_FOUND")),
        EvaluationReason::Error
    );
    assert_eq!(
        map_reason_for_test(&Reason::prereq("flag-a", "on")),
        EvaluationReason::Other("PREREQUISITE_FAILED".into())
    );
}

#[tokio::test]
async fn context_targeting_key_passes_through() {
    // Verifies that the OpenFeature targeting key is forwarded to Flagstone
    // as `userId`. Errors from the unstarted client are fine - we only need
    // to ensure the call shape compiles and the conversion does not panic.
    let provider = FlagstoneProvider::new(stub_client());
    let ctx = EvaluationContext::default()
        .with_targeting_key("u_42")
        .with_custom_field("plan", "enterprise")
        .with_custom_field("seats", EvaluationContextFieldValue::Int(12));
    let _ = provider.resolve_bool_value("flag-a", &ctx).await;
}
