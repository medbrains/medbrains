//! Preliminary hospital intake questionnaire and deterministic setup blueprint generator (CP-1a).

use medbrains_core::bricks::{find, with_dependencies};
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Maximum beds accepted in one intake profile to keep capacity math bounded.
pub const MAX_INTAKE_BEDS: u32 = 10_000;
/// Maximum campuses accepted in one intake profile.
pub const MAX_INTAKE_CAMPUSES: u16 = 250;

/// Errors raised when validating preliminary hospital intake answers.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum IntakeError {
    /// Facility name was empty or whitespace.
    #[error("facility name is required")]
    MissingFacilityName,
    /// Zero clinical seats were requested.
    #[error("at least one clinical seat is required")]
    ZeroSeats,
    /// Campuses or beds exceeded bounded limits.
    #[error("capacity out of bounds: {0}")]
    CapacityOutOfBounds(&'static str),
    /// An unknown brick code was requested.
    #[error("unknown brick id: {0}")]
    UnknownBrick(String),
}

/// Target hosting substrate selected during discovery.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeploymentSubstrate {
    CloudAws,
    CloudAzure,
    CloudGcp,
    OnPremVm,
    BareMetal,
    SovereignAirGap,
}

/// Commercial package edition recommended from intake answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageEdition {
    ClinicStarter,
    MultiSpecialtyGrowth,
    TertiaryEnterprise,
    SovereignAirGap,
}

/// Regulatory and clinical governance flags captured during preliminary discovery.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[allow(clippy::struct_excessive_bools)]
pub struct RegulatoryFlags {
    pub dispenses_controlled_drugs: bool,
    pub offers_ultrasound_or_prenatal: bool,
    pub operates_blood_bank: bool,
    pub national_health_exchange: bool,
    pub seeks_hospital_accreditation: bool,
    pub has_24x7_emergency: bool,
}

/// Preliminary hospital onboarding questionnaire answers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[allow(clippy::struct_excessive_bools)]
pub struct IntakeProfile {
    pub facility_name: String,
    pub country_code: String,
    pub campuses: u16,
    pub total_beds: u32,
    pub icu_beds: u32,
    pub ot_rooms: u16,
    pub clinical_seats: u32,
    pub substrate: DeploymentSubstrate,
    pub regulatory: RegulatoryFlags,
    pub has_inhouse_lab: bool,
    pub has_inhouse_pharmacy: bool,
    pub has_radiology_pacs: bool,
    pub has_lis_analyzers: bool,
    pub needs_legacy_migration: bool,
    pub handheld_scanners: u16,
    pub extra_bricks: Vec<String>,
}

/// Recommended hardware bill of materials derived from facility scale and substrate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct HardwareBom {
    pub main_servers: u16,
    pub ha_standby_nodes: u16,
    pub critical_manual_workstations: u16,
    pub handheld_scanners: u16,
}

/// Complete deterministic setup blueprint produced from an [`IntakeProfile`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetupBlueprint {
    pub facility_name: String,
    pub edition: PackageEdition,
    pub substrate: DeploymentSubstrate,
    pub bricks: Vec<String>,
    pub compliance_tracks: Vec<String>,
    pub hardware: HardwareBom,
    pub advisories: Vec<String>,
}

/// Recommends a [`PackageEdition`] from deployment substrate, beds, and multi-campus scale.
#[must_use]
pub const fn recommend_edition(profile: &IntakeProfile) -> PackageEdition {
    if matches!(profile.substrate, DeploymentSubstrate::SovereignAirGap) {
        return PackageEdition::SovereignAirGap;
    }
    if profile.campuses > 1 || profile.total_beds >= 150 || profile.ot_rooms >= 4 {
        return PackageEdition::TertiaryEnterprise;
    }
    if profile.total_beds > 0 || profile.ot_rooms > 0 || profile.regulatory.has_24x7_emergency {
        return PackageEdition::MultiSpecialtyGrowth;
    }
    PackageEdition::ClinicStarter
}

/// Validates required fields, bounded capacities, and requested extra brick identifiers.
fn validate_intake(profile: &IntakeProfile) -> Result<(), IntakeError> {
    if profile.facility_name.trim().is_empty() {
        return Err(IntakeError::MissingFacilityName);
    }
    if profile.clinical_seats == 0 {
        return Err(IntakeError::ZeroSeats);
    }
    if profile.campuses == 0 || profile.campuses > MAX_INTAKE_CAMPUSES {
        return Err(IntakeError::CapacityOutOfBounds("campuses must be 1..=250"));
    }
    if profile.total_beds > MAX_INTAKE_BEDS || profile.icu_beds > profile.total_beds {
        return Err(IntakeError::CapacityOutOfBounds(
            "beds or icu_beds out of bounds",
        ));
    }
    for brick in &profile.extra_bricks {
        if find(brick).is_none() {
            return Err(IntakeError::UnknownBrick(brick.clone()));
        }
    }
    Ok(())
}

/// Computes the dependency-closed brick list for `profile` and `edition`.
fn select_bricks(profile: &IntakeProfile, edition: PackageEdition) -> Vec<String> {
    let mut wanted: Vec<&str> = vec!["registration", "billing", "opd"];
    if profile.total_beds > 0 {
        wanted.extend(["ipd", "nursing", "diet"]);
    }
    if profile.ot_rooms > 0 {
        wanted.push("ot");
    }
    if profile.has_inhouse_lab {
        wanted.push("lab");
    }
    if profile.has_inhouse_pharmacy {
        wanted.push("pharmacy");
    }
    if profile.has_radiology_pacs || profile.regulatory.offers_ultrasound_or_prenatal {
        wanted.push("radiology");
    }
    if profile.regulatory.operates_blood_bank {
        wanted.push("blood_bank");
    }
    if profile.regulatory.has_24x7_emergency {
        wanted.push("emergency");
    }
    if matches!(
        edition,
        PackageEdition::TertiaryEnterprise | PackageEdition::SovereignAirGap
    ) {
        wanted.extend(["inventory", "reports", "hr"]);
    }
    wanted.extend(profile.extra_bricks.iter().map(String::as_str));
    with_dependencies(&wanted)
        .into_iter()
        .map(str::to_owned)
        .collect()
}

/// Validates preliminary intake answers and computes the complete [`SetupBlueprint`].
///
/// # Errors
/// Returns [`IntakeError`] if required fields are missing, out of bounds, or name unknown bricks.
pub fn evaluate_intake(profile: &IntakeProfile) -> Result<SetupBlueprint, IntakeError> {
    validate_intake(profile)?;
    let edition = recommend_edition(profile);
    let bricks = select_bricks(profile, edition);
    let (compliance_tracks, advisories) = collect_governance(profile, edition);
    let ha_nodes = u16::from(
        profile.total_beds >= 50 || profile.icu_beds > 0 || profile.regulatory.has_24x7_emergency,
    );
    let icu_u16 = u16::try_from(profile.icu_beds.min(u32::from(u16::MAX))).unwrap_or(0);
    Ok(SetupBlueprint {
        facility_name: profile.facility_name.trim().to_owned(),
        edition,
        substrate: profile.substrate,
        bricks,
        compliance_tracks,
        hardware: HardwareBom {
            main_servers: profile.campuses,
            ha_standby_nodes: ha_nodes.saturating_mul(profile.campuses),
            critical_manual_workstations: profile.ot_rooms.saturating_add(icu_u16),
            handheld_scanners: profile.handheld_scanners,
        },
        advisories,
    })
}

/// Collects statutory compliance tracks and operational advisories from intake answers.
fn collect_governance(
    profile: &IntakeProfile,
    edition: PackageEdition,
) -> (Vec<String>, Vec<String>) {
    let mut tracks = vec![
        "facility_licensing".to_owned(),
        "patient_privacy".to_owned(),
    ];
    let mut advisories = Vec::new();
    if profile.regulatory.dispenses_controlled_drugs {
        tracks.push("controlled_substance_dual_register".to_owned());
    }
    if profile.regulatory.offers_ultrasound_or_prenatal {
        tracks.push("prenatal_imaging_statutory_forms".to_owned());
    }
    if profile.regulatory.operates_blood_bank {
        tracks.push("blood_bank_traceability".to_owned());
    }
    if profile.regulatory.national_health_exchange {
        tracks.push("national_health_exchange_interop".to_owned());
    }
    if profile.regulatory.seeks_hospital_accreditation {
        tracks.push("hospital_accreditation_checklists".to_owned());
    }
    if profile.ot_rooms > 0 || profile.icu_beds > 0 {
        advisories.push(
            "Pin OT/ICU workstations to `critical_manual_only` OS update tier before go-live."
                .to_owned(),
        );
    }
    if edition == PackageEdition::SovereignAirGap {
        advisories.push(
            "Provision offline PQ USB signing kit and 365-day `.mblease` before cutover."
                .to_owned(),
        );
    }
    (tracks, advisories)
}
