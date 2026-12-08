#![cfg(test)]
//! Unit tests for bounded TTL price cache (positive & negative) and provider fallbacks (CP-2a.2b).

use medbrains_control_plane::infra_pricing::{
    InfraPricingError, InfraProvider, InfraSizingInput, InfraSizingSpec, PriceSourceKind,
    fallback_estimate, size_hospital_infra,
};

use crate::infra_adapters::{EstimateCtx, cache_get, cache_put, estimate_provider};

/// Builds a deterministic test lookup context for one provider and region.
fn test_ctx<'a>(p: InfraProvider, r: &'a str, s: &'a InfraSizingSpec) -> EstimateCtx<'a> {
    EstimateCtx {
        provider: p,
        region: r,
        currency: "USD",
        exponent: 2,
        sizing: s,
        now_unix: 2_000,
    }
}

#[tokio::test]
async fn caches_positive_and_negative_with_ttl_and_keeps_fallbacks_honest()
-> Result<(), InfraPricingError> {
    let sizing = size_hospital_infra(&InfraSizingInput {
        campuses: 1,
        total_beds: 50,
        icu_beds: 4,
        clinical_seats: 60,
        has_radiology_pacs: false,
        high_availability: false,
    })?;
    let base = fallback_estimate(
        InfraProvider::Azure,
        "eastus".into(),
        "USD".into(),
        2,
        sizing.clone(),
        "x".into(),
    );
    let mut live = base.clone();
    live.source = PriceSourceKind::LiveProviderApi;
    cache_put("cp-2a2b-pos-key".into(), 1_000, 21_600, live);
    assert!(
        cache_get("cp-2a2b-pos-key", 2_000)
            .is_some_and(|e| e.source == PriceSourceKind::CachedProviderApi)
    );
    assert!(cache_get("cp-2a2b-pos-key", 50_000).is_none());

    cache_put("cp-2a2b-neg-key".into(), 1_000, 120, base);
    assert!(
        cache_get("cp-2a2b-neg-key", 1_050)
            .is_some_and(|e| e.source == PriceSourceKind::OfficialCalculatorLink)
    );
    assert!(cache_get("cp-2a2b-neg-key", 1_200).is_none());

    let air = estimate_provider(test_ctx(InfraProvider::SovereignOnPrem, "on-prem", &sizing)).await;
    assert_eq!(air.source, PriceSourceKind::OfflineHardwareBom);
    assert_eq!(air.monthly_total_minor, None);

    let ovh = estimate_provider(test_ctx(InfraProvider::OvhBareMetal, "us-east-va", &sizing)).await;
    assert_eq!(ovh.source, PriceSourceKind::OfficialCalculatorLink);
    assert!(ovh.calculator_url.contains("ovhcloud.com"));

    assert_eq!(
        crate::infra_cloud_adapters::format_amz_date(1_700_000_000),
        "20231114T221320Z"
    );
    assert_eq!(
        crate::infra_cloud_adapters::format_amz_date(0),
        "19700101T000000Z"
    );
    let auth = crate::infra_cloud_adapters::build_aws_sigv4_auth(
        "TESTACCESSKEY001",
        "test-secret-not-a-real-key",
        Some("tok-123"),
        "20261208T120000Z",
        "{}",
    );
    assert_eq!(
        auth.as_deref(),
        Some(
            "AWS4-HMAC-SHA256 Credential=TESTACCESSKEY001/20261208/us-east-1/pricing/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-security-token;x-amz-target, Signature=f0a4e78d4191f5e009978009d05203ba15921fc23d08260ee1d1aebef802dc80"
        )
    );
    Ok(())
}
