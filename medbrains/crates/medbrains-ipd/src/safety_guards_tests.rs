#![cfg(test)]

use chrono::Utc;
use medbrains_core::ipd::{AdmissionStatus, IpdMedicationAdministration, MarStatus};
use medbrains_server_core::error::AppError;
use uuid::Uuid;

use crate::safety_guards::{
    check_mar_update, ensure_admission_is_active, is_blank, validate_bed_change,
    validate_death_summary_preconditions,
};

/// Build a minimal MAR row fixture for transition-guard unit tests.
fn sample_mar(status: MarStatus, is_high_alert: bool) -> IpdMedicationAdministration {
    let now = Utc::now();
    IpdMedicationAdministration {
        id: Uuid::new_v4(),
        tenant_id: Uuid::new_v4(),
        admission_id: Uuid::new_v4(),
        prescription_item_id: None,
        drug_name: "Insulin Regular".to_owned(),
        dose: "10 U".to_owned(),
        route: "SC".to_owned(),
        frequency: Some("OD".to_owned()),
        scheduled_at: now,
        administered_at: None,
        status,
        administered_by: None,
        witnessed_by: None,
        barcode_verified: true,
        is_high_alert,
        hold_reason: None,
        refused_reason: None,
        prn_reason: None,
        missed_reason: None,
        double_checked_by: None,
        notes: None,
        batch_stock_id: None,
        batch_number: None,
        batch_expiry: None,
        created_at: now,
        updated_at: now,
        patients_own: false,
    }
}

#[test]
fn mar_blocks_high_alert_self_admin_and_administered_mutation() {
    let high_alert = sample_mar(MarStatus::Scheduled, true);
    assert!(matches!(
        check_mar_update(&high_alert, MarStatus::SelfAdministered),
        Err(AppError::BadRequest(_))
    ));
    assert!(check_mar_update(&high_alert, MarStatus::Given).is_ok());

    let routine = sample_mar(MarStatus::Scheduled, false);
    assert!(check_mar_update(&routine, MarStatus::SelfAdministered).is_ok());
    assert!(check_mar_update(&routine, MarStatus::Held).is_ok());

    for done in [MarStatus::Given, MarStatus::SelfAdministered] {
        let existing = sample_mar(done, false);
        assert!(matches!(
            check_mar_update(&existing, MarStatus::Held),
            Err(AppError::Conflict(_))
        ));
    }
}

#[test]
fn admission_must_be_admitted_for_mar_and_infusions() {
    assert!(ensure_admission_is_active(AdmissionStatus::Admitted).is_ok());
    for inactive in [
        AdmissionStatus::Discharged,
        AdmissionStatus::Deceased,
        AdmissionStatus::Transferred,
        AdmissionStatus::Absconded,
    ] {
        assert!(matches!(
            ensure_admission_is_active(inactive),
            Err(AppError::Conflict(_))
        ));
    }
}

#[test]
fn bed_status_rejects_occupied_target_and_occupied_beds() {
    for occupied_target in ["occupied", "occupied_transfer_pending"] {
        assert!(matches!(
            validate_bed_change(occupied_target, None),
            Err(AppError::BadRequest(_))
        ));
    }
    for allowed_target in ["vacant_clean", "vacant_dirty", "blocked", "maintenance"] {
        assert!(validate_bed_change(allowed_target, None).is_ok());
    }

    assert!(matches!(
        validate_bed_change("vacant_clean", Some(("occupied", None))),
        Err(AppError::Conflict(_))
    ));
    assert!(matches!(
        validate_bed_change("vacant_clean", Some(("occupied_transfer_pending", None))),
        Err(AppError::Conflict(_))
    ));
    assert!(matches!(
        validate_bed_change("vacant_clean", Some(("vacant_clean", Some(Uuid::new_v4())))),
        Err(AppError::Conflict(_))
    ));
    assert!(validate_bed_change("vacant_clean", Some(("vacant_dirty", None))).is_ok());
    assert!(validate_bed_change("maintenance", Some(("blocked", None))).is_ok());
}

#[test]
fn death_summary_requires_deceased_discharge_and_rejects_duplicates() {
    assert!(validate_death_summary_preconditions(Some("deceased"), false).is_ok());
    for non_deceased in [None, Some("normal"), Some("lama"), Some("referred")] {
        assert!(matches!(
            validate_death_summary_preconditions(non_deceased, false),
            Err(AppError::Conflict(_))
        ));
    }
    assert!(matches!(
        validate_death_summary_preconditions(Some("deceased"), true),
        Err(AppError::Conflict(_))
    ));
}

#[test]
fn is_blank_detects_missing_and_whitespace_reasons() {
    assert!(is_blank(&None));
    assert!(is_blank(&Some(String::new())));
    assert!(is_blank(&Some("   \t\n ".to_owned())));
    assert!(!is_blank(&Some("Patient NPO".to_owned())));
    assert!(!is_blank(&Some(" Refused by patient ".to_owned())));
    assert!(matches!(
        validate_bed_change("occupied", Some(("vacant_clean", None))),
        Err(AppError::BadRequest(_))
    ));
    assert!(matches!(
        validate_bed_change("blocked", Some(("vacant_dirty", Some(Uuid::new_v4())))),
        Err(AppError::Conflict(_))
    ));
}
