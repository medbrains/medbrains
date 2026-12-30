#![cfg(test)]
//! Unit tests for the deterministic base agentic engine in [`crate::agentic`].

use crate::agentic::{
    AutonomyMode, AutonomyModule, AutonomyPolicy, OpdLifecycleDecision, OpdLifecycleInput,
    StatutoryHardLock, TriageAcuity, TriageInputError, TriageVitalsInput, classify_triage,
    evaluate_opd_lifecycle,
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

/// Proves REQ-AGT-001: fail-safe `Off` defaults across every module for `new()` and `Default`.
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
    use {AutonomyMode as Mo, AutonomyModule as Mod};
    let mut policy = AutonomyPolicy::new();
    let updates = [
        (Mod::RegistrationIntake, Mo::DraftAndConfirm),
        (Mod::TriageVitals, Mo::Off),
        (Mod::OpdLifecycle, Mo::HandsFree),
        (Mod::LabNormalDispatch, Mo::HandsFree),
        (Mod::PharmacyStaging, Mo::DraftAndConfirm),
        (Mod::HousekeepingTurnover, Mo::HandsFree),
    ];
    for (m, mode) in updates {
        policy.set_module_mode(m, mode);
    }
    for (m, expected) in updates {
        assert_eq!(policy.mode_for(m), expected);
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

/// Proves REQ-AGT-002: all five statutory hard locks refuse `HandsFree` while permitting `Off` and `DraftAndConfirm`.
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

/// Builds a `TriageVitalsInput` concisely for boundary and validation tests.
const fn vitals(
    spo2_pct: Option<u8>,
    systolic_bp: Option<u16>,
    heart_rate: Option<u16>,
    temp_tenths_c: Option<u16>,
    red_flag_symptom: bool,
) -> TriageVitalsInput {
    TriageVitalsInput {
        spo2_pct,
        systolic_bp,
        heart_rate,
        temp_tenths_c,
        red_flag_symptom,
    }
}

/// Proves REQ-AGT-003: empty/out-of-range vitals are rejected; valid boundaries classify `GreenRoutine`.
#[test]
fn triage_validation_and_green_boundaries() {
    assert_eq!(
        classify_triage(&TriageVitalsInput::default()),
        Err(TriageInputError::NoMeasurements)
    );
    let invalid = [
        (vitals(Some(0), None, None, None, false), "spo2_pct"),
        (vitals(Some(101), None, None, None, false), "spo2_pct"),
        (vitals(Some(255), None, None, None, false), "spo2_pct"),
        (vitals(None, Some(29), None, None, false), "systolic_bp"),
        (vitals(None, Some(301), None, None, false), "systolic_bp"),
        (vitals(None, None, Some(19), None, false), "heart_rate"),
        (vitals(None, None, Some(301), None, false), "heart_rate"),
        (vitals(None, None, None, Some(249), false), "temp_tenths_c"),
        (vitals(None, None, None, Some(451), false), "temp_tenths_c"),
    ];
    for (input, field) in invalid {
        assert!(
            matches!(classify_triage(&input), Err(TriageInputError::OutOfRange(m)) if m.starts_with(field))
        );
    }
    for input in [
        vitals(Some(92), Some(90), Some(109), Some(382), false),
        vitals(Some(100), Some(159), Some(72), Some(370), false),
    ] {
        assert!(
            matches!(classify_triage(&input), Ok(a) if a.acuity == TriageAcuity::GreenRoutine && !a.escalate_immediately)
        );
    }
}

/// Proves REQ-AGT-004: all four red-tier triggers and boundaries escalate immediately.
#[test]
fn triage_red_immediate_triggers_and_boundaries() {
    let cases = [
        vitals(None, None, None, None, true),
        vitals(Some(91), None, None, None, false),
        vitals(None, Some(89), None, None, false),
        vitals(None, None, Some(131), None, false),
    ];
    for input in cases {
        assert!(
            matches!(classify_triage(&input), Ok(a) if a.acuity == TriageAcuity::RedImmediate && a.escalate_immediately && !a.reason.is_empty())
        );
    }
}

/// Proves REQ-AGT-004: all three yellow-tier triggers classify urgent and red overrides yellow.
#[test]
fn triage_yellow_urgent_boundaries_and_red_precedence() {
    let yellow_cases = [
        vitals(None, None, None, Some(383), false),
        vitals(None, Some(160), None, None, false),
        vitals(None, None, Some(110), None, false),
        vitals(None, None, Some(130), None, false),
    ];
    for input in yellow_cases {
        assert!(
            matches!(classify_triage(&input), Ok(a) if a.acuity == TriageAcuity::YellowUrgent && !a.escalate_immediately)
        );
    }
    let red_over_yellow =
        classify_triage(&vitals(Some(90), Some(170), Some(115), Some(395), false));
    assert!(
        matches!(red_over_yellow, Ok(a) if a.acuity == TriageAcuity::RedImmediate && a.escalate_immediately)
    );
}

/// Proves REQ-AGT-005: exhaustive lifecycle matrix invariant across all modes and order states.
#[test]
fn opd_lifecycle_exhaustive_safety_invariants() {
    let modes = [
        AutonomyMode::Off,
        AutonomyMode::DraftAndConfirm,
        AutonomyMode::HandsFree,
    ];
    for mode in modes {
        for signed in [false, true] {
            for critical in [false, true] {
                for normal_ready in [false, true] {
                    for lab in [0, 1] {
                        for rad in [0, 1] {
                            for rx in [0, 1] {
                                let input = OpdLifecycleInput {
                                    policy_mode: mode,
                                    clinician_signed_off: signed,
                                    pending_lab_orders: lab,
                                    pending_radiology_orders: rad,
                                    pending_pharmacy_orders: rx,
                                    normal_diagnostic_results_arrived: normal_ready,
                                    has_critical_lab_value: critical,
                                };
                                let decision = evaluate_opd_lifecycle(&input);
                                if critical {
                                    assert_eq!(
                                        decision,
                                        OpdLifecycleDecision::HardBlockedCriticalAlert
                                    );
                                }
                                let can_auto_close = !critical
                                    && signed
                                    && mode == AutonomyMode::HandsFree
                                    && !normal_ready
                                    && lab == 0
                                    && rad == 0
                                    && rx == 0;
                                assert_eq!(
                                    decision == OpdLifecycleDecision::AutoCloseEncounter,
                                    can_auto_close
                                );
                            }
                        }
                    }
                }
            }
        }
    }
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
    use OpdLifecycleDecision as D;
    let cases = [
        (
            OpdLifecycleInput {
                pending_lab_orders: 1,
                normal_diagnostic_results_arrived: true,
                ..signed_off_input(AutonomyMode::HandsFree)
            },
            D::HoldForDiagnostics,
        ),
        (
            OpdLifecycleInput {
                pending_radiology_orders: 2,
                ..signed_off_input(AutonomyMode::DraftAndConfirm)
            },
            D::HoldForDiagnostics,
        ),
        (
            OpdLifecycleInput {
                normal_diagnostic_results_arrived: true,
                pending_pharmacy_orders: 1,
                ..signed_off_input(AutonomyMode::HandsFree)
            },
            D::QueueZeroFeeReportReview,
        ),
        (
            OpdLifecycleInput {
                pending_pharmacy_orders: 1,
                ..signed_off_input(AutonomyMode::HandsFree)
            },
            D::HoldForPharmacyDispense,
        ),
        (
            signed_off_input(AutonomyMode::HandsFree),
            D::AutoCloseEncounter,
        ),
        (
            signed_off_input(AutonomyMode::DraftAndConfirm),
            D::DraftAutoClosePrompt,
        ),
    ];
    for (input, expected) in cases {
        assert_eq!(evaluate_opd_lifecycle(&input), expected);
    }
}
