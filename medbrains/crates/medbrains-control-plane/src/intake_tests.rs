//! Unit tests for Control Plane preliminary hospital intake and setup blueprints (CP-1a).
#![cfg(test)]

use crate::intake::{
    DeploymentSubstrate, IntakeError, IntakeProfile, PackageEdition, RegulatoryFlags,
    evaluate_intake,
};

/// Builds a baseline tertiary multi-specialty hospital intake profile for testing.
fn sample_hospital() -> IntakeProfile {
    IntakeProfile {
        facility_name: "City General Campus".to_owned(),
        country_code: "IN".to_owned(),
        campuses: 2,
        total_beds: 200,
        icu_beds: 24,
        ot_rooms: 6,
        clinical_seats: 350,
        substrate: DeploymentSubstrate::BareMetal,
        regulatory: RegulatoryFlags {
            dispenses_controlled_drugs: true,
            offers_ultrasound_or_prenatal: true,
            operates_blood_bank: true,
            national_health_exchange: true,
            seeks_hospital_accreditation: true,
            has_24x7_emergency: true,
        },
        has_inhouse_lab: true,
        has_inhouse_pharmacy: true,
        has_radiology_pacs: true,
        has_lis_analyzers: true,
        needs_legacy_migration: true,
        handheld_scanners: 18,
        extra_bricks: vec!["cath_lab".to_owned()],
    }
}

/// Intake validates bounds, resolves brick dependencies, recommends editions, and builds hardware BOM.
#[test]
fn intake_validates_and_recommends_edition_bricks_and_bom() -> Result<(), IntakeError> {
    let bp = evaluate_intake(&sample_hospital())?;
    assert_eq!(bp.edition, PackageEdition::TertiaryEnterprise);
    for expected in [
        "registration",
        "billing",
        "opd",
        "ipd",
        "ot",
        "blood_bank",
        "cath_lab",
    ] {
        assert!(
            bp.bricks.iter().any(|b| b == expected),
            "missing {expected}"
        );
    }
    assert_eq!(bp.hardware.main_servers, 2);
    assert_eq!(bp.hardware.ha_standby_nodes, 2);
    assert_eq!(bp.hardware.critical_manual_workstations, 30);
    assert_eq!(bp.hardware.handheld_scanners, 18);
    assert!(!bp.compliance_tracks.is_empty() && !bp.advisories.is_empty());

    let mut clinic = sample_hospital();
    clinic.campuses = 1;
    clinic.total_beds = 0;
    clinic.icu_beds = 0;
    clinic.ot_rooms = 0;
    clinic.regulatory = RegulatoryFlags::default();
    clinic.extra_bricks.clear();
    assert_eq!(
        evaluate_intake(&clinic)?.edition,
        PackageEdition::ClinicStarter
    );

    let mut airgap = sample_hospital();
    airgap.substrate = DeploymentSubstrate::SovereignAirGap;
    assert_eq!(
        evaluate_intake(&airgap)?.edition,
        PackageEdition::SovereignAirGap
    );

    let mut bad_name = sample_hospital();
    bad_name.facility_name = "   ".to_owned();
    assert_eq!(
        evaluate_intake(&bad_name),
        Err(IntakeError::MissingFacilityName)
    );

    let mut bad_brick = sample_hospital();
    bad_brick.extra_bricks = vec!["nonexistent_brick".to_owned()];
    assert!(matches!(
        evaluate_intake(&bad_brick),
        Err(IntakeError::UnknownBrick(_))
    ));

    let mut bad_beds = sample_hospital();
    bad_beds.icu_beds = bad_beds.total_beds + 1;
    assert!(matches!(
        evaluate_intake(&bad_beds),
        Err(IntakeError::CapacityOutOfBounds(_))
    ));
    Ok(())
}
