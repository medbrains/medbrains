#![cfg(test)]
//! Unit tests for Control Plane infrastructure sizing and provider pricing helpers (CP-2a.1).

use crate::infra_pricing::{
    InfraPricingError as E, InfraProvider as P, InfraSizingInput, PriceSourceKind, RegionZone as Z,
    STANDARD_MONTHLY_HOURS, fallback_estimate, hourly_to_monthly_minor, normalize_currency,
    size_hospital_infra,
};
use crate::intake::DeploymentSubstrate as S;

/// Builds an [`InfraSizingInput`] for compact test assertions.
fn inp(campuses: u16, beds: u32, icu: u32, seats: u32, pacs: bool, ha: bool) -> InfraSizingInput {
    InfraSizingInput {
        campuses,
        total_beds: beds,
        icu_beds: icu,
        clinical_seats: seats,
        has_radiology_pacs: pacs,
        high_availability: ha,
    }
}

#[test]
fn sizes_clinic_growth_and_enterprise_tiers_deterministically() {
    assert!(
        size_hospital_infra(&inp(1, 0, 0, 12, false, false)).is_ok_and(|s| {
            s.app_vcpu == 2
                && s.app_nodes == 1
                && !s.db_ha_standby
                && s.azure_vm_sku == "Standard_D2s_v5"
                && s.object_storage_gb == 100
        })
    );
    assert!(
        size_hospital_infra(&inp(1, 100, 12, 150, true, false)).is_ok_and(|s| {
            s.app_vcpu == 4
                && s.app_nodes == 2
                && s.db_ha_standby
                && s.azure_vm_sku == "Standard_D4s_v5"
                && s.object_storage_gb == 1_200
        })
    );
    assert!(
        size_hospital_infra(&inp(3, 400, 40, 500, true, true)).is_ok_and(|s| {
            s.app_vcpu == 8
                && s.app_nodes == 6
                && s.aws_instance_type == "m7i.2xlarge"
                && s.gcp_machine_type == "n2-standard-8"
        })
    );
}

#[test]
fn validates_bounds_currency_and_hourly_conversion() {
    assert_eq!(
        size_hospital_infra(&inp(0, 10, 0, 5, false, false)),
        Err(E::CapacityOutOfBounds("campuses"))
    );
    assert_eq!(
        size_hospital_infra(&inp(1, 10, 20, 5, false, false)),
        Err(E::CapacityOutOfBounds("beds"))
    );
    assert_eq!(
        size_hospital_infra(&inp(1, 10, 0, 0, false, false)),
        Err(E::CapacityOutOfBounds("clinical_seats"))
    );
    assert_eq!(normalize_currency(" usd "), Ok("USD".into()));
    assert_eq!(normalize_currency("US"), Err(E::InvalidCurrency));
    assert_eq!(normalize_currency("12A"), Err(E::InvalidCurrency));
    assert_eq!(
        hourly_to_monthly_minor(0.202, STANDARD_MONTHLY_HOURS, 2),
        Ok(14_746)
    );
    assert_eq!(
        hourly_to_monthly_minor(10.0, STANDARD_MONTHLY_HOURS, 0),
        Ok(7_300)
    );
    assert_eq!(hourly_to_monthly_minor(-0.1, 730, 2), Err(E::InvalidRate));
    assert_eq!(
        hourly_to_monthly_minor(f64::NAN, 730, 2),
        Err(E::InvalidRate)
    );
    assert_eq!(hourly_to_monthly_minor(1.0, 730, 5), Err(E::InvalidRate));
}

#[test]
fn maps_providers_regions_and_honest_fallbacks() {
    assert_eq!(P::from_substrate(S::CloudAzure), P::Azure);
    assert_eq!(P::from_substrate(S::BareMetal), P::VultrBareMetal);
    assert_eq!(P::Azure.default_region(Z::SouthAsia), "centralindia");
    assert_eq!(P::Aws.default_region(Z::Europe), "eu-central-1");
    assert_eq!(P::VultrBareMetal.default_region(Z::SouthAsia), "bom");
    assert!(
        P::Aws
            .official_calculator_url()
            .starts_with("https://calculator.aws")
    );

    let Ok(spec) = size_hospital_infra(&inp(1, 100, 12, 150, true, false)) else {
        return;
    };
    let air = fallback_estimate(
        P::SovereignOnPrem,
        "on-prem".into(),
        "USD".into(),
        2,
        spec.clone(),
        "BOM".into(),
    );
    assert_eq!(air.source, PriceSourceKind::OfflineHardwareBom);
    assert_eq!(air.monthly_total_minor, None);

    let gcp = fallback_estimate(
        P::Gcp,
        "asia-south1".into(),
        "USD".into(),
        2,
        spec,
        "Link".into(),
    );
    assert_eq!(gcp.source, PriceSourceKind::OfficialCalculatorLink);
    assert!(gcp.calculator_url.contains("cloud.google.com"));
}
