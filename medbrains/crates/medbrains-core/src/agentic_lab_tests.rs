#![cfg(test)]

use crate::agentic::{AutonomyMode as M, AutonomyModule, AutonomyPolicy, StatutoryHardLock as L};
use crate::agentic_lab::{
    LabDispatchDecision as D, LabDispatchInput as In, LabPanelControls as Ctrl,
    LabParameterObservation as Obs, LabResultFlag as F, MAX_PANEL_PARAMETERS, check_delta_breach,
    evaluate_lab_dispatch,
};

/// Builds a hospital policy with only `lab_normal_dispatch` set to `mode`.
fn policy(mode: M) -> AutonomyPolicy {
    let mut p = AutonomyPolicy::new();
    p.set_module_mode(AutonomyModule::LabNormalDispatch, mode);
    p
}

/// Builds a lab parameter observation helper.
const fn obs(cur: i64, prior: Option<i64>, max_pct: Option<u16>, flag: F) -> Obs {
    Obs {
        current_milli: cur,
        prior_milli: prior,
        max_delta_pct: max_pct,
        flag,
    }
}

/// Verifies integer delta-check math, zero-baseline handling, and sample mix-up detection.
#[test]
fn delta_check_catches_unexpected_shifts_without_float_drift() {
    assert_eq!(check_delta_breach(12_000, Some(10_000), Some(25)), None);
    assert_eq!(check_delta_breach(13_500, Some(10_000), Some(25)), Some(35));
    assert_eq!(check_delta_breach(500, Some(0), Some(20)), Some(100));
    assert_eq!(check_delta_breach(0, Some(0), Some(20)), None);

    let input = In {
        controls: Ctrl {
            westgard_qc_passed: true,
            pathologist_verified: false,
            critical_readback_recorded: false,
        },
        parameters: vec![obs(9_000, Some(14_000), Some(20), F::Normal)],
    };
    let plan = evaluate_lab_dispatch(&policy(M::HandsFree), &input);
    assert_eq!(
        (
            plan.decision,
            plan.delta_breach_count,
            plan.queue_zero_fee_review
        ),
        (D::HoldDeltaCheckReview, 1, false)
    );
}

/// Verifies Power-of-Ten panel bound and HandsFree normal auto-dispatch with zero-fee review.
#[test]
fn hands_free_auto_dispatches_clean_normal_panel_and_caps_rows() {
    let params: Vec<_> = (0..(MAX_PANEL_PARAMETERS + 10))
        .map(|_| obs(10_000, Some(10_200), Some(15), F::Normal))
        .collect();
    let input = In {
        controls: Ctrl {
            westgard_qc_passed: true,
            pathologist_verified: false,
            critical_readback_recorded: false,
        },
        parameters: params,
    };
    let plan = evaluate_lab_dispatch(&policy(M::HandsFree), &input);
    assert_eq!(
        (plan.decision, plan.hard_lock, plan.queue_zero_fee_review),
        (D::AutoDispatchNormalAndQueueReview, None, true)
    );

    let empty = In {
        controls: input.controls,
        parameters: Vec::new(),
    };
    assert_eq!(
        evaluate_lab_dispatch(&policy(M::HandsFree), &empty).decision,
        D::HoldSpecimenInvalid
    );
}

/// Computes expected dispatch decision and statutory lock for one safety-matrix combination.
const fn expected(mode: M, flag: F, qc: bool, verified: bool, readback: bool) -> (D, Option<L>) {
    if matches!(flag, F::CriticalPanic) && !readback {
        return (D::HardBlockedCriticalReadback, Some(L::CriticalLabValue));
    }
    if !qc {
        return (D::HoldWestgardQcFailed, None);
    }
    if matches!(flag, F::SpecimenInvalid) {
        return (D::HoldSpecimenInvalid, None);
    }
    if matches!(flag, F::AbnormalHighLow | F::CriticalPanic) && !verified {
        return (D::HoldAbnormalPathologistReview, None);
    }
    if matches!(mode, M::Off) {
        return (D::ManualPolicy, None);
    }
    if matches!(mode, M::HandsFree) && matches!(flag, F::Normal) {
        return (D::AutoDispatchNormalAndQueueReview, None);
    }
    (D::DraftDispatchAwaitingConfirm, None)
}

/// Exhaustive 96-case matrix proving critical, invalid, or QC-failed panels never auto-dispatch.
#[test]
fn exhaustive_safety_matrix_never_auto_dispatches_critical_or_failed_qc() {
    let mut checked = 0usize;
    for mode in [M::Off, M::DraftAndConfirm, M::HandsFree] {
        let pol = policy(mode);
        for flag in [
            F::Normal,
            F::AbnormalHighLow,
            F::CriticalPanic,
            F::SpecimenInvalid,
        ] {
            for qc in [false, true] {
                for verified in [false, true] {
                    for readback in [false, true] {
                        let input = In {
                            controls: Ctrl {
                                westgard_qc_passed: qc,
                                pathologist_verified: verified,
                                critical_readback_recorded: readback,
                            },
                            parameters: vec![obs(10_000, None, None, flag)],
                        };
                        let plan = evaluate_lab_dispatch(&pol, &input);
                        assert_eq!(
                            (plan.decision, plan.hard_lock),
                            expected(mode, flag, qc, verified, readback)
                        );
                        checked += 1;
                    }
                }
            }
        }
    }
    assert_eq!(checked, 96);
}
