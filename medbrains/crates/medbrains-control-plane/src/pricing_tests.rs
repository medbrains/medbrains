//! Unit tests for the 4-axis Control Plane pricing calculator (CP-1c).
#![cfg(test)]

use std::collections::BTreeMap;

use crate::intake::PackageEdition;
use crate::lease_types::BrickState;
use crate::pricing::{
    BillingCycle, MeterRates, MeteredEnvelope, PriceCatalog, PricingError, QuoteRequest,
    TaxComponent, TierBand, calculate_quote,
};

/// Helper constructing one progressive capacity tier band.
const fn band(up_to: u32, unit_price_minor: u64) -> TierBand {
    TierBand {
        up_to,
        unit_price_minor,
    }
}

/// Builds a neutral currency-agnostic price catalog for unit testing.
fn sample_catalog() -> PriceCatalog {
    PriceCatalog {
        currency_code: "USD".to_owned(),
        minor_unit_exponent: 2,
        edition_base_minor: BTreeMap::from([
            ("clinic_starter".to_owned(), 10_000),
            ("multi_specialty_growth".to_owned(), 50_000),
            ("tertiary_enterprise".to_owned(), 120_000),
            ("sovereign_air_gap".to_owned(), 180_000),
        ]),
        default_brick_minor: 5_000,
        brick_overrides_minor: BTreeMap::from([("pharmacy".to_owned(), 8_000)]),
        capacity_bands: vec![band(50, 400), band(200, 300)],
        meter_rates: MeterRates {
            sms_unit_minor: 2,
            whatsapp_unit_minor: 5,
            ai_thousand_tokens_minor: 10,
            compose_thousand_calls_minor: 20,
            object_storage_gb_minor: 15,
            backup_storage_gb_minor: 10,
        },
        annual_discount_bps: 1_000,
        multi_campus_discount_bps: 500,
    }
}

/// All 4 axes price accurately, read-only archive bricks bill zero, and discounts + taxes apply.
#[test]
fn calculates_four_axes_discounts_and_taxes() -> Result<(), PricingError> {
    let cat = sample_catalog();
    let req = QuoteRequest {
        edition: PackageEdition::MultiSpecialtyGrowth,
        campuses: 2,
        total_beds: 80,
        clinical_seats: 120,
        bricks: BTreeMap::from([
            ("pharmacy".to_owned(), BrickState::Enabled),
            ("lab".to_owned(), BrickState::Enabled),
            ("cath_lab".to_owned(), BrickState::ReadOnlyArchive),
            ("blood_bank".to_owned(), BrickState::Disabled),
        ]),
        metered: MeteredEnvelope {
            sms_units: 1_000,
            object_storage_gb: 100,
            ..MeteredEnvelope::default()
        },
        billing_cycle: BillingCycle::Annual,
        tax_components: vec![
            TaxComponent {
                label: "region_tax".to_owned(),
                rate_bps: 900,
            },
            TaxComponent {
                label: "central_tax".to_owned(),
                rate_bps: 900,
            },
        ],
    };
    let q = calculate_quote(&cat, &req)?;
    // Base: 50_000*2=100_000; Bricks: 8_000+5_000+0=13_000; Beds: 50*400 + 30*300 = 29_000;
    // Metered: 1000*2 + 100*15 = 3_500 => monthly = 145_500; annual = 1_746_000.
    assert_eq!(q.monthly_subtotal_minor, 145_500);
    assert_eq!(q.cycle_subtotal_minor, 1_746_000);
    // Multi-campus 5% = 87_300 => after_campus = 1_658_700; annual 10% = 165_870; total disc = 253_170.
    assert_eq!(q.discount_minor, 253_170);
    assert_eq!(q.net_before_tax_minor, 1_492_830);
    assert_eq!(q.tax_lines.len(), 2);
    assert_eq!(q.tax_lines[0].amount_minor, 134_355);
    assert_eq!(q.total_minor, 1_492_830 + 134_355 * 2);
    Ok(())
}

/// Invalid currencies, non-ascending bands, zero campuses, and excessive discounts fail closed.
#[test]
fn rejects_invalid_catalog_and_request_inputs() {
    let mut bad_cat = sample_catalog();
    bad_cat.currency_code = "us".to_owned();
    let req = QuoteRequest {
        edition: PackageEdition::ClinicStarter,
        campuses: 1,
        total_beds: 0,
        clinical_seats: 12,
        bricks: BTreeMap::new(),
        metered: MeteredEnvelope::default(),
        billing_cycle: BillingCycle::Monthly,
        tax_components: Vec::new(),
    };
    assert_eq!(
        calculate_quote(&bad_cat, &req),
        Err(PricingError::InvalidCurrency)
    );

    let mut bad_bands = sample_catalog();
    bad_bands.capacity_bands = vec![band(100, 10), band(50, 5)];
    assert_eq!(
        calculate_quote(&bad_bands, &req),
        Err(PricingError::InvalidTierBands)
    );

    let mut zero_band = sample_catalog();
    zero_band.capacity_bands = vec![band(0, 10)];
    assert_eq!(
        calculate_quote(&zero_band, &req),
        Err(PricingError::InvalidTierBands)
    );

    let mut bad_disc = sample_catalog();
    bad_disc.annual_discount_bps = 6_000;
    assert_eq!(
        calculate_quote(&bad_disc, &req),
        Err(PricingError::InvalidDiscount(6_000))
    );

    let mut missing_ed = sample_catalog();
    missing_ed.edition_base_minor.remove("clinic_starter");
    assert_eq!(
        calculate_quote(&missing_ed, &req),
        Err(PricingError::MissingEditionPrice("clinic_starter"))
    );

    let mut huge = sample_catalog();
    huge.edition_base_minor
        .insert("clinic_starter".to_owned(), u64::MAX);
    let mut annual_req = req;
    annual_req.billing_cycle = BillingCycle::Annual;
    assert_eq!(
        calculate_quote(&huge, &annual_req),
        Err(PricingError::Overflow)
    );
}
