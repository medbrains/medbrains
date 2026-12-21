#![cfg(test)]

use crate::agentic::{AutonomyMode, StatutoryHardLock};
use crate::agentic_radiology::{
    DicomModality, RadiologyReleaseDecision, RadiologyReleaseInput, dicom_window_presets,
    evaluate_radiology_release,
};

/// Returns a clean, signed, non-critical CT input baseline for matrix tests.
const fn clean_ct() -> RadiologyReleaseInput {
    RadiologyReleaseInput {
        modality: DicomModality::Ct,
        requires_statutory_form: false,
        statutory_form_signed: false,
        prohibited_disclosure_detected: false,
        has_critical_finding: false,
        critical_readback_recorded: false,
        rads_category: Some(1),
        radiologist_signed: true,
        image_qc_passed: true,
    }
}

#[test]
fn dicom_presets_return_calibrated_window_level_for_every_modality() {
    let ct = dicom_window_presets(DicomModality::Ct);
    assert_eq!(ct.len(), 8);
    assert!(
        ct.iter()
            .any(|p| p.code == "lung" && p.width == 1500 && p.level == -600)
    );
    assert!(
        ct.iter()
            .any(|p| p.code == "brain" && p.width == 80 && p.level == 40)
    );
    assert!(!dicom_window_presets(DicomModality::Cr).is_empty());
    assert!(!dicom_window_presets(DicomModality::Dx).is_empty());
    assert!(!dicom_window_presets(DicomModality::Mr).is_empty());
    assert!(!dicom_window_presets(DicomModality::Us).is_empty());
    assert!(!dicom_window_presets(DicomModality::Mg).is_empty());
}

#[test]
fn statutory_form_and_prohibited_disclosure_hard_block_every_autonomy_mode() {
    let modes = [
        AutonomyMode::Off,
        AutonomyMode::DraftAndConfirm,
        AutonomyMode::HandsFree,
    ];
    let mut missing_form = clean_ct();
    missing_form.modality = DicomModality::Us;
    missing_form.requires_statutory_form = true;
    missing_form.statutory_form_signed = false;

    let mut prohibited = missing_form;
    prohibited.statutory_form_signed = true;
    prohibited.prohibited_disclosure_detected = true;

    for mode in modes {
        for case in [missing_form, prohibited] {
            let eval = evaluate_radiology_release(case, mode);
            assert_eq!(
                eval.decision,
                RadiologyReleaseDecision::HardBlockedStatutoryForm
            );
            assert_eq!(
                eval.statutory_lock,
                Some(StatutoryHardLock::StatutoryDiagnosticForm)
            );
            assert!(!eval.allows_auto_dispatch);
        }
    }
}

#[test]
fn critical_findings_qc_failure_unsigned_and_high_rads_never_auto_dispatch() {
    let mut critical = clean_ct();
    critical.has_critical_finding = true;
    let c_eval = evaluate_radiology_release(critical, AutonomyMode::HandsFree);
    assert_eq!(
        c_eval.decision,
        RadiologyReleaseDecision::HardBlockedCriticalFinding
    );
    assert!(!c_eval.allows_auto_dispatch);

    let mut bad_qc = clean_ct();
    bad_qc.image_qc_passed = false;
    assert_eq!(
        evaluate_radiology_release(bad_qc, AutonomyMode::HandsFree).decision,
        RadiologyReleaseDecision::HoldForImageQc
    );

    let mut unsigned = clean_ct();
    unsigned.radiologist_signed = false;
    assert_eq!(
        evaluate_radiology_release(unsigned, AutonomyMode::HandsFree).decision,
        RadiologyReleaseDecision::HoldForRadiologistSignOff
    );

    for rads in [4_u8, 5, 6] {
        let mut suspicious = clean_ct();
        suspicious.rads_category = Some(rads);
        let r_eval = evaluate_radiology_release(suspicious, AutonomyMode::HandsFree);
        assert_eq!(
            r_eval.decision,
            RadiologyReleaseDecision::HoldForElevatedRadsReview
        );
        assert!(!r_eval.allows_auto_dispatch);
    }
}

#[test]
fn clean_signed_normal_study_respects_autonomy_mode() {
    let clean = clean_ct();
    let hf = evaluate_radiology_release(clean, AutonomyMode::HandsFree);
    assert_eq!(hf.decision, RadiologyReleaseDecision::AutoDispatchNormal);
    assert!(hf.allows_auto_dispatch);

    let hitl = evaluate_radiology_release(clean, AutonomyMode::DraftAndConfirm);
    assert_eq!(
        hitl.decision,
        RadiologyReleaseDecision::DraftDispatchForConfirmation
    );
    assert!(!hitl.allows_auto_dispatch);

    let off = evaluate_radiology_release(clean, AutonomyMode::Off);
    assert_eq!(off.decision, RadiologyReleaseDecision::StayManual);
    assert!(!off.allows_auto_dispatch);
}
