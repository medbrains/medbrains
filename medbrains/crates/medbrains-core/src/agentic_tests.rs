#![cfg(test)]
//! Unit tests for the deterministic base agentic engine in [`crate::agentic`].

use crate::agentic::{
    AutonomyMode, AutonomyModule, AutonomyPolicy, OpdLifecycleDecision, OpdLifecycleInput,
    StatutoryHardLock, TriageAcuity, TriageVitalsInput, classify_triage, evaluate_opd_lifecycle,
};

/// Returns all six workflow modules for exhaustive switchboard checks.
const fn all_modules() -> [AutonomyModule; 6] {
    [
        AutonomyModule::RegistrationIntake,
        AutonomyModule::TriageVitals,
        AutonomyModule::OpdLifecycle,
        AutonomyModule::LabNormalDispatch,
        AutonomyModule::PharmacyStaging,
        AutonomyModule::HousekeepingTurnover,
    ]
}

/// Returns all five immovable statutory hard locks for exhaustive checks.
const fn all_statutory_locks() -> [StatutoryHardLock; 5] {
    [
        StatutoryHardLock::ControlledSubstanceDispense,
        StatutoryHardLock::StatutoryDiagnosticForm,
        StatutoryHardLock::BloodCrossmatch,
        StatutoryHardLock::CriticalLabValue,
        StatutoryHardLock::ClinicalSignOff,
    ]
}

/// Builds a baseline signed-off OPD lifecycle input with zero pending orders.
const fn signed_off_input(mode: AutonomyMode) -> OpdLifecycleInput {
    OpdLifecycleInput {
        policy_mode: mode,
        clinician_signed_off: true,
        pending_lab_orders: 0,
        pending_radiology_orders: 0,
        pending_pharmacy_orders: 0,
        normal_diagnostic_results_arrived: false,
        has_critical_lab_value: false,
    }
}

/// Verifies fail-safe `Off` defaults across every module for both `new()` and `Default`.
#[test]
fn policy_defaults_to_off_fail_safe() {
    let from_new = AutonomyPolicy::new();
    let from_default = AutonomyPolicy::default();
    assert_eq!(from_new, from_default);

    for module in all_modules() {
        assert_eq!(from_new.mode_for(module), AutonomyMode::Off);
    }
}

/// Verifies setting one module mode leaves all sibling modules unchanged.
#[test]
fn policy_sets_and_reads_each_module_independently() {
    let mut policy = AutonomyPolicy::new();
    let updates = [
        (
            AutonomyModule::RegistrationIntake,
            AutonomyMode::DraftAndConfirm,
        ),
        (AutonomyModule::TriageVitals, AutonomyMode::Off),
        (AutonomyModule::OpdLifecycle, AutonomyMode::HandsFree),
        (AutonomyModule::LabNormalDispatch, AutonomyMode::HandsFree),
        (
            AutonomyModule::PharmacyStaging,
            AutonomyMode::DraftAndConfirm,
        ),
        (
            AutonomyModule::HousekeepingTurnover,
            AutonomyMode::HandsFree,
        ),
    ];

    for (module, mode) in updates {
        policy.set_module_mode(module, mode);
    }
    for (module, expected) in updates {
        assert_eq!(policy.mode_for(module), expected);
    }
}

/// Verifies partial JSON deserialisation defaults omitted modules to fail-safe `Off`.
#[test]
fn policy_partial_json_defaults_missing_modules_to_off() {
    let parsed: Result<AutonomyPolicy, _> =
        serde_json::from_str(r#"{"opd_lifecycle":"HandsFree"}"#);
    assert!(parsed.is_ok());
    if let Ok(policy) = parsed {
        assert_eq!(
            policy.mode_for(AutonomyModule::OpdLifecycle),
            AutonomyMode::HandsFree
        );
        assert_eq!(
            policy.mode_for(AutonomyModule::RegistrationIntake),
            AutonomyMode::Off
        );
        assert_eq!(
            policy.mode_for(AutonomyModule::TriageVitals),
            AutonomyMode::Off
        );
    }
}

/// Verifies all five statutory hard locks refuse `HandsFree` while permitting `Off` and `DraftAndConfirm`.
#[test]
fn statutory_hard_locks_always_refuse_hands_free() {
    for lock in all_statutory_locks() {
        assert!(!lock.allows_hands_free());
        assert_ne!(lock.statutory_basis(), "");

        assert!(AutonomyPolicy::try_unlock_statutory(lock, AutonomyMode::Off).is_ok());
        assert!(AutonomyPolicy::try_unlock_statutory(lock, AutonomyMode::DraftAndConfirm).is_ok());

        let result = AutonomyPolicy::try_unlock_statutory(lock, AutonomyMode::HandsFree);
        assert!(result.is_err());
        if let Err(err) = result {
            assert_eq!(err.lock, lock);
            assert_eq!(err.requested, AutonomyMode::HandsFree);
            assert_eq!(err.basis, lock.statutory_basis());
            assert!(err.to_string().contains(lock.statutory_basis()));
        }
    }
}

/// Verifies empty (`None`) vitals and normal boundary values classify as `GreenRoutine`.
#[test]
fn triage_none_and_green_boundaries() {
    let empty = classify_triage(&TriageVitalsInput::default());
    assert_eq!(empty.acuity, TriageAcuity::GreenRoutine);
    assert!(!empty.escalate_immediately);

    let green_edge = classify_triage(&TriageVitalsInput {
        spo2_pct: Some(92),
        systolic_bp: Some(90),
        heart_rate: Some(109),
        temp_tenths_c: Some(382),
        red_flag_symptom: false,
    });
    assert_eq!(green_edge.acuity, TriageAcuity::GreenRoutine);
    assert!(!green_edge.escalate_immediately);

    let green_upper_bp = classify_triage(&TriageVitalsInput {
        spo2_pct: Some(99),
        systolic_bp: Some(159),
        heart_rate: Some(72),
        temp_tenths_c: Some(370),
        red_flag_symptom: false,
    });
    assert_eq!(green_upper_bp.acuity, TriageAcuity::GreenRoutine);
    assert!(!green_upper_bp.escalate_immediately);
}

/// Verifies all four red-tier triggers and boundary transitions escalate immediately.
#[test]
fn triage_red_immediate_triggers_and_boundaries() {
    let cases = [
        TriageVitalsInput {
            red_flag_symptom: true,
            ..TriageVitalsInput::default()
        },
        TriageVitalsInput {
            spo2_pct: Some(91),
            ..TriageVitalsInput::default()
        },
        TriageVitalsInput {
            systolic_bp: Some(89),
            ..TriageVitalsInput::default()
        },
        TriageVitalsInput {
            heart_rate: Some(131),
            ..TriageVitalsInput::default()
        },
    ];

    for input in cases {
        let assessment = classify_triage(&input);
        assert_eq!(assessment.acuity, TriageAcuity::RedImmediate);
        assert!(assessment.escalate_immediately);
        assert_ne!(assessment.reason, "");
    }
}

/// Verifies all three yellow-tier triggers and confirms red takes precedence over yellow.
#[test]
fn triage_yellow_urgent_boundaries_and_red_precedence() {
    let yellow_cases = [
        TriageVitalsInput {
            temp_tenths_c: Some(383),
            ..TriageVitalsInput::default()
        },
        TriageVitalsInput {
            systolic_bp: Some(160),
            ..TriageVitalsInput::default()
        },
        TriageVitalsInput {
            heart_rate: Some(110),
            ..TriageVitalsInput::default()
        },
        TriageVitalsInput {
            heart_rate: Some(130),
            ..TriageVitalsInput::default()
        },
    ];

    for input in yellow_cases {
        let assessment = classify_triage(&input);
        assert_eq!(assessment.acuity, TriageAcuity::YellowUrgent);
        assert!(!assessment.escalate_immediately);
    }

    let red_over_yellow = classify_triage(&TriageVitalsInput {
        spo2_pct: Some(90),
        systolic_bp: Some(170),
        heart_rate: Some(115),
        temp_tenths_c: Some(395),
        red_flag_symptom: false,
    });
    assert_eq!(red_over_yellow.acuity, TriageAcuity::RedImmediate);
    assert!(red_over_yellow.escalate_immediately);
}

/// Verifies critical lab alerts override `HandsFree` and unsigned encounters alike.
#[test]
fn opd_lifecycle_critical_lab_overrides_all_modes() {
    let critical_hands_free = OpdLifecycleInput {
        has_critical_lab_value: true,
        normal_diagnostic_results_arrived: true,
        ..signed_off_input(AutonomyMode::HandsFree)
    };
    assert_eq!(
        evaluate_opd_lifecycle(&critical_hands_free),
        OpdLifecycleDecision::HardBlockedCriticalAlert
    );

    let critical_unsigned = OpdLifecycleInput {
        policy_mode: AutonomyMode::Off,
        clinician_signed_off: false,
        has_critical_lab_value: true,
        ..OpdLifecycleInput::default()
    };
    assert_eq!(
        evaluate_opd_lifecycle(&critical_unsigned),
        OpdLifecycleDecision::HardBlockedCriticalAlert
    );
}

/// Verifies clinician sign-off and `Off` mode gates precede order-based transitions.
#[test]
fn opd_lifecycle_signoff_and_off_mode_guards() {
    let unsigned = OpdLifecycleInput {
        policy_mode: AutonomyMode::HandsFree,
        clinician_signed_off: false,
        ..OpdLifecycleInput::default()
    };
    assert_eq!(
        evaluate_opd_lifecycle(&unsigned),
        OpdLifecycleDecision::AwaitingClinicianSignOff
    );

    let manual_off = signed_off_input(AutonomyMode::Off);
    assert_eq!(
        evaluate_opd_lifecycle(&manual_off),
        OpdLifecycleDecision::StayOpenManual
    );
}

/// Verifies diagnostic holds, zero-fee report review queuing, pharmacy holds, and auto-finish.
#[test]
fn opd_lifecycle_order_aware_transitions() {
    let lab_pending = OpdLifecycleInput {
        pending_lab_orders: 1,
        normal_diagnostic_results_arrived: true,
        ..signed_off_input(AutonomyMode::HandsFree)
    };
    assert_eq!(
        evaluate_opd_lifecycle(&lab_pending),
        OpdLifecycleDecision::HoldForDiagnostics
    );

    let rad_pending = OpdLifecycleInput {
        pending_radiology_orders: 2,
        ..signed_off_input(AutonomyMode::DraftAndConfirm)
    };
    assert_eq!(
        evaluate_opd_lifecycle(&rad_pending),
        OpdLifecycleDecision::HoldForDiagnostics
    );

    let normal_ready = OpdLifecycleInput {
        normal_diagnostic_results_arrived: true,
        pending_pharmacy_orders: 1,
        ..signed_off_input(AutonomyMode::HandsFree)
    };
    assert_eq!(
        evaluate_opd_lifecycle(&normal_ready),
        OpdLifecycleDecision::QueueZeroFeeReportReview
    );

    let pharmacy_pending = OpdLifecycleInput {
        pending_pharmacy_orders: 1,
        ..signed_off_input(AutonomyMode::HandsFree)
    };
    assert_eq!(
        evaluate_opd_lifecycle(&pharmacy_pending),
        OpdLifecycleDecision::HoldForPharmacyDispense
    );

    assert_eq!(
        evaluate_opd_lifecycle(&signed_off_input(AutonomyMode::HandsFree)),
        OpdLifecycleDecision::AutoCloseEncounter
    );
    assert_eq!(
        evaluate_opd_lifecycle(&signed_off_input(AutonomyMode::DraftAndConfirm)),
        OpdLifecycleDecision::DraftAutoClosePrompt
    );
}
