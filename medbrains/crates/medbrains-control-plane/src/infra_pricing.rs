//! Provider-agnostic hospital infrastructure sizing and official calculator contracts (CP-2a).

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::intake::{DeploymentSubstrate, MAX_INTAKE_BEDS, MAX_INTAKE_CAMPUSES};

/// Standard cloud billing hours per month (`365 * 24 / 12 = 730`).
pub const STANDARD_MONTHLY_HOURS: u32 = 730;

/// Errors raised while validating infrastructure sizing or converting provider rates.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum InfraPricingError {
    /// Campus or bed count exceeded bounded sizing limits.
    #[error("infrastructure capacity out of bounds: {0}")]
    CapacityOutOfBounds(&'static str),
    /// Currency code was not a 3-letter ASCII ISO-4217 code.
    #[error("currency code must be a 3-letter ASCII code")]
    InvalidCurrency,
    /// Provider returned a negative, non-finite, or overflowing rate.
    #[error("invalid provider unit rate")]
    InvalidRate,
}

/// Supported cloud, bare-metal, and sovereign hosting providers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum InfraProvider { Aws, Azure, Gcp, VultrBareMetal, OvhBareMetal, SovereignOnPrem }

/// Global deployment geography used to select each provider's nearest official region.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum RegionZone { SouthAsia, NorthAmerica, Europe, SoutheastAsia, MiddleEast }

/// Provenance of an infrastructure estimate so the UI never presents fallbacks as live prices.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum PriceSourceKind { LiveProviderApi, CachedProviderApi, OfficialCalculatorLink, OfflineHardwareBom }

/// Hospital scale inputs used to compute deterministic compute, database, and storage targets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InfraSizingInput {
    pub campuses: u16,
    pub total_beds: u32,
    pub icu_beds: u32,
    pub clinical_seats: u32,
    pub has_radiology_pacs: bool,
    pub high_availability: bool,
}

/// Deterministic infrastructure hardware/cloud sizing targets derived from hospital scale.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InfraSizingSpec {
    pub app_vcpu: u16,
    pub app_ram_gb: u16,
    pub app_nodes: u16,
    pub db_vcpu: u16,
    pub db_ram_gb: u16,
    pub db_ha_standby: bool,
    pub block_storage_gb: u32,
    pub object_storage_gb: u32,
    pub backup_storage_gb: u32,
    pub azure_vm_sku: String,
    pub aws_instance_type: String,
    pub gcp_machine_type: String,
}

/// One itemized infrastructure line returned from a live provider pricing API.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InfraLineItem {
    pub category: String,
    pub provider_sku: String,
    pub description: String,
    pub quantity: u32,
    pub unit_monthly_minor: u64,
    pub monthly_minor: u64,
}

/// Infrastructure cost estimate for one provider and region.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InfraProviderEstimate {
    pub provider: InfraProvider,
    pub region: String,
    pub currency_code: String,
    pub minor_unit_exponent: u8,
    pub source: PriceSourceKind,
    pub fetched_at_unix: Option<u64>,
    pub calculator_url: String,
    pub sizing: InfraSizingSpec,
    pub items: Vec<InfraLineItem>,
    pub monthly_total_minor: Option<u64>,
    pub notes: Vec<String>,
}

impl InfraProvider {
    /// Maps a discovery [`DeploymentSubstrate`] to its default [`InfraProvider`].
    #[must_use]
    pub const fn from_substrate(substrate: DeploymentSubstrate) -> Self {
        match substrate {
            DeploymentSubstrate::CloudAws => Self::Aws,
            DeploymentSubstrate::CloudAzure => Self::Azure,
            DeploymentSubstrate::CloudGcp => Self::Gcp,
            DeploymentSubstrate::BareMetal => Self::VultrBareMetal,
            DeploymentSubstrate::OnPremVm | DeploymentSubstrate::SovereignAirGap => {
                Self::SovereignOnPrem
            }
        }
    }

    /// Returns the official vendor pricing calculator URL for transparent verification.
    #[must_use]
    pub const fn official_calculator_url(self) -> &'static str {
        match self {
            Self::Aws => "https://calculator.aws/",
            Self::Azure => "https://azure.microsoft.com/en-us/pricing/calculator/",
            Self::Gcp => "https://cloud.google.com/products/calculator/",
            Self::VultrBareMetal => "https://www.vultr.com/pricing/#bare-metal",
            Self::OvhBareMetal => "https://us.ovhcloud.com/bare-metal/prices/",
            Self::SovereignOnPrem => "https://medbrains.in/os",
        }
    }

    /// Resolves a global [`RegionZone`] to this provider's official region code.
    #[must_use]
    #[rustfmt::skip]
    pub const fn default_region(self, zone: RegionZone) -> &'static str {
        match (self, zone) {
            (Self::Aws, RegionZone::SouthAsia) => "ap-south-1",
            (Self::Aws, RegionZone::NorthAmerica) => "us-east-1",
            (Self::Aws, RegionZone::Europe) => "eu-central-1",
            (Self::Aws, RegionZone::SoutheastAsia) => "ap-southeast-1",
            (Self::Aws, RegionZone::MiddleEast) => "me-central-1",
            (Self::Azure, RegionZone::SouthAsia) => "centralindia",
            (Self::Azure, RegionZone::NorthAmerica) => "eastus",
            (Self::Azure, RegionZone::Europe) => "germanywestcentral",
            (Self::Azure, RegionZone::SoutheastAsia) => "southeastasia",
            (Self::Azure, RegionZone::MiddleEast) => "uaenorth",
            (Self::Gcp, RegionZone::SouthAsia) => "asia-south1",
            (Self::Gcp, RegionZone::NorthAmerica) => "us-central1",
            (Self::Gcp, RegionZone::Europe) => "europe-west3",
            (Self::Gcp, RegionZone::SoutheastAsia) => "asia-southeast1",
            (Self::Gcp, RegionZone::MiddleEast) => "me-central1",
            (Self::VultrBareMetal, RegionZone::SouthAsia) => "bom",
            (Self::VultrBareMetal, RegionZone::NorthAmerica) => "ewr",
            (Self::VultrBareMetal, RegionZone::Europe) | (Self::OvhBareMetal, RegionZone::Europe | RegionZone::MiddleEast) => "fra",
            (Self::VultrBareMetal, RegionZone::SoutheastAsia) | (Self::OvhBareMetal, RegionZone::SouthAsia | RegionZone::SoutheastAsia) => "sgp",
            (Self::VultrBareMetal, RegionZone::MiddleEast) => "tlv",
            (Self::OvhBareMetal, RegionZone::NorthAmerica) => "us-east-va",
            (Self::SovereignOnPrem, _) => "on-prem",
        }
    }
}

/// Validates a 3-letter ASCII ISO-4217 currency code and normalizes it to uppercase.
///
/// # Errors
/// Returns [`InfraPricingError::InvalidCurrency`] if `code` is not exactly 3 ASCII letters.
pub fn normalize_currency(code: &str) -> Result<String, InfraPricingError> {
    let trimmed = code.trim();
    if trimmed.len() != 3 || !trimmed.bytes().all(|b| b.is_ascii_alphabetic()) {
        return Err(InfraPricingError::InvalidCurrency);
    }
    Ok(trimmed.to_ascii_uppercase())
}

/// Computes deterministic compute, PostgreSQL, and storage sizing from hospital scale.
///
/// # Errors
/// Returns [`InfraPricingError::CapacityOutOfBounds`] when campuses, beds, or seats are invalid.
pub fn size_hospital_infra(input: &InfraSizingInput) -> Result<InfraSizingSpec, InfraPricingError> {
    if input.campuses == 0 || input.campuses > MAX_INTAKE_CAMPUSES {
        return Err(InfraPricingError::CapacityOutOfBounds("campuses"));
    }
    if input.total_beds > MAX_INTAKE_BEDS || input.icu_beds > input.total_beds {
        return Err(InfraPricingError::CapacityOutOfBounds("beds"));
    }
    if input.clinical_seats == 0 {
        return Err(InfraPricingError::CapacityOutOfBounds("clinical_seats"));
    }
    let enterprise = input.campuses > 1 || input.total_beds >= 150 || input.clinical_seats >= 250;
    let growth = !enterprise && (input.total_beds >= 25 || input.clinical_seats >= 40);
    let (vcpu, ram, az, aws, gcp) = if enterprise {
        (8, 32, "Standard_D8s_v5", "m7i.2xlarge", "n2-standard-8")
    } else if growth {
        (4, 16, "Standard_D4s_v5", "m7i.xlarge", "n2-standard-4")
    } else {
        (2, 8, "Standard_D2s_v5", "m7i.large", "n2-standard-2")
    };
    let ha = input.high_availability || enterprise || input.icu_beds > 0;
    let app_nodes = if ha {
        input.campuses.saturating_mul(2)
    } else {
        input.campuses
    };
    let pacs_gb: u32 = if input.has_radiology_pacs { 1_000 } else { 100 };
    let bed_gb = input.total_beds.saturating_mul(2);
    let block_storage_gb = 128_u32.saturating_add(bed_gb);
    Ok(InfraSizingSpec {
        app_vcpu: vcpu,
        app_ram_gb: ram,
        app_nodes,
        db_vcpu: vcpu,
        db_ram_gb: ram,
        db_ha_standby: ha,
        block_storage_gb,
        object_storage_gb: pacs_gb.saturating_add(bed_gb),
        backup_storage_gb: block_storage_gb.saturating_mul(2),
        azure_vm_sku: az.to_string(),
        aws_instance_type: aws.to_string(),
        gcp_machine_type: gcp.to_string(),
    })
}

/// Converts a floating-point hourly rate into integer minor units for `hours_per_month`.
///
/// # Errors
/// Returns [`InfraPricingError::InvalidRate`] when `hourly_rate` is negative, non-finite, or overflows.
pub fn hourly_to_monthly_minor(
    hourly_rate: f64,
    hours_per_month: u32,
    exponent: u8,
) -> Result<u64, InfraPricingError> {
    if !hourly_rate.is_finite() || hourly_rate < 0.0 || exponent > 4 {
        return Err(InfraPricingError::InvalidRate);
    }
    let scale = 10_f64.powi(i32::from(exponent));
    let monthly = (hourly_rate * f64::from(hours_per_month) * scale).round();
    if !monthly.is_finite() || monthly < 0.0 || monthly > 1e15 {
        return Err(InfraPricingError::InvalidRate);
    }
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    Ok(monthly as u64)
}

/// Builds an honest non-live estimate linking to the provider's official calculator or offline BOM.
#[must_use]
pub fn fallback_estimate(
    provider: InfraProvider,
    region: String,
    currency_code: String,
    minor_unit_exponent: u8,
    sizing: InfraSizingSpec,
    note: String,
) -> InfraProviderEstimate {
    let source = if provider == InfraProvider::SovereignOnPrem {
        PriceSourceKind::OfflineHardwareBom
    } else {
        PriceSourceKind::OfficialCalculatorLink
    };
    InfraProviderEstimate {
        provider,
        region,
        currency_code,
        minor_unit_exponent,
        source,
        fetched_at_unix: None,
        calculator_url: provider.official_calculator_url().to_string(),
        sizing,
        items: Vec::new(),
        monthly_total_minor: None,
        notes: vec![note],
    }
}
