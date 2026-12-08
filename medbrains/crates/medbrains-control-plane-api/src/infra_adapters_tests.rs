#![cfg(test)]
//! Unit tests for bounded TTL price cache and offline/calculator provider fallbacks (CP-2a.2b).

use medbrains_control_plane::infra_pricing::{
    InfraPricingError, InfraProvider, InfraSizingInput, InfraSizingSpec, PriceSourceKind,
    fallback_estimate, size_hospital_infra,
};

use crate::infra_adapters::{EstimateCtx, cache_get, cache_put, estimate_provider};

/// Builds a deterministic test lookup context for one provider and region.
fn test_ctx<'a>(
    provider: InfraProvider,
    region: &'a str,
    sizing: &'a InfraSizingSpec,
) -> EstimateCtx<'a> {
    EstimateCtx {
        provider,
        region,
        currency: "USD",
        exponent: 2,
        sizing,
        now_unix: 2_000,
    }
}

#[tokio::test]
async fn caches_with_ttl_and_keeps_sovereign_and_unconfigured_providers_honest()
-> Result<(), InfraPricingError> {
    let sizing = size_hospital_infra(&InfraSizingInput {
        campuses: 1,
        total_beds: 50,
        icu_beds: 4,
        clinical_seats: 60,
        has_radiology_pacs: false,
        high_availability: false,
    })?;
    let est = fallback_estimate(
        InfraProvider::Azure,
        "eastus".into(),
        "USD".into(),
        2,
        sizing.clone(),
        "cached".into(),
    );
    cache_put("cp-2a2b-ttl-key".into(), 1_000, est);
    let hit = cache_get("cp-2a2b-ttl-key", 2_000);
    assert!(hit.is_some_and(|e| e.source == PriceSourceKind::CachedProviderApi));
    assert!(cache_get("cp-2a2b-ttl-key", 50_000).is_none());

    let air = estimate_provider(test_ctx(InfraProvider::SovereignOnPrem, "on-prem", &sizing)).await;
    assert_eq!(air.source, PriceSourceKind::OfflineHardwareBom);
    assert_eq!(air.monthly_total_minor, None);

    let aws = estimate_provider(test_ctx(InfraProvider::Aws, "ap-south-1", &sizing)).await;
    assert_eq!(aws.source, PriceSourceKind::OfficialCalculatorLink);
    assert!(aws.calculator_url.starts_with("https://calculator.aws"));
    Ok(())
}
