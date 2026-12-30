//! Wire types and error definitions for the 4-axis Control Plane pricing engine (CP-1c).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::intake::PackageEdition;
use crate::lease_types::BrickState;

/// Errors returned while validating pricing inputs or computing a quote.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum PricingError {
    #[error("currency code must be a 3-letter ASCII code")]
    InvalidCurrency,
    #[error("campuses must be at least 1")]
    ZeroCampuses,
    #[error("tier bands must be non-empty and strictly ascending")]
    InvalidTierBands,
    #[error("discount basis points out of range: {0}")]
    InvalidDiscount(u32),
    #[error("tax component `{0}` has invalid rate or empty label")]
    InvalidTax(String),
    #[error("catalog missing base price for edition `{0}`")]
    MissingEditionPrice(&'static str),
    #[error("arithmetic overflow while calculating quote")]
    Overflow,
}

/// Billing cadence for a hospital subscription quote.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum BillingCycle { Monthly, Annual }

/// One progressive capacity band priced per bed (hospitals) or clinical seat (clinics).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct TierBand {
    pub up_to: u32,
    pub unit_price_minor: u64,
}

/// Monthly metered envelope quantities priced on axis 4.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MeteredEnvelope {
    pub sms_units: u64,
    pub whatsapp_units: u64,
    pub ai_tokens_thousands: u64,
    pub compose_api_thousands: u64,
    pub object_storage_gb: u64,
    pub backup_storage_gb: u64,
}

/// Per-unit minor-currency rates for axis 4 metered usage.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MeterRates {
    pub sms_unit_minor: u64,
    pub whatsapp_unit_minor: u64,
    pub ai_thousand_tokens_minor: u64,
    pub compose_thousand_calls_minor: u64,
    pub object_storage_gb_minor: u64,
    pub backup_storage_gb_minor: u64,
}

/// Declarative, jurisdiction-agnostic tax component (e.g., split state/federal or export zero).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaxComponent {
    pub label: String,
    pub rate_bps: u32,
}

/// Price book configuring all four pricing axes for a target currency.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PriceCatalog {
    pub currency_code: String,
    pub minor_unit_exponent: u8,
    pub edition_base_minor: BTreeMap<String, u64>,
    pub default_brick_minor: u64,
    pub brick_overrides_minor: BTreeMap<String, u64>,
    pub capacity_bands: Vec<TierBand>,
    pub meter_rates: MeterRates,
    pub annual_discount_bps: u32,
    pub multi_campus_discount_bps: u32,
}

/// Input request for calculating a hospital commercial quote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QuoteRequest {
    pub edition: PackageEdition,
    pub campuses: u16,
    pub total_beds: u32,
    pub clinical_seats: u32,
    pub bricks: BTreeMap<String, BrickState>,
    pub metered: MeteredEnvelope,
    pub billing_cycle: BillingCycle,
    pub tax_components: Vec<TaxComponent>,
}

/// Which of the four locked pricing axes a quote line belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum PricingAxis { BasePlatform, BrickSubscription, CapacityTier, MeteredUsage }

/// One itemized line in a computed pricing quote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QuoteLineItem {
    pub axis: PricingAxis,
    pub code: String,
    pub quantity: u64,
    pub unit_minor: u64,
    pub amount_minor: u64,
}

/// Computed tax line for one declarative [`TaxComponent`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaxLine {
    pub label: String,
    pub rate_bps: u32,
    pub amount_minor: u64,
}

/// Complete itemized commercial quote across all 4 axes, discounts, and taxes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PricingQuote {
    pub currency_code: String,
    pub minor_unit_exponent: u8,
    pub billing_cycle: BillingCycle,
    pub items: Vec<QuoteLineItem>,
    pub monthly_subtotal_minor: u64,
    pub cycle_subtotal_minor: u64,
    pub discount_minor: u64,
    pub net_before_tax_minor: u64,
    pub tax_lines: Vec<TaxLine>,
    pub total_minor: u64,
}
