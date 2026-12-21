//! Deterministic Laboratory autoverification, delta-check, and critical-value read-back lock.

use serde::{Deserialize, Serialize};

use crate::agentic::{AutonomyMode, AutonomyModule, AutonomyPolicy, StatutoryHardLock};

/// Maximum parameters evaluated per lab panel (Power-of-Ten upper bound).
pub const MAX_PANEL_PARAMETERS: usize = 64;

/// Clinical classification of one measured laboratory parameter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum LabResultFlag {
    Normal,
    AbnormalHighLow,
    CriticalPanic,
    SpecimenInvalid,
}

/// One measured lab parameter in exact fixed-point milli-units (`value * 1000`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabParameterObservation {
    pub current_milli: i64,
    pub prior_milli: Option<i64>,
    pub max_delta_pct: Option<u16>,
    pub flag: LabResultFlag,
}

/// Quality-control and clinical sign-off context for a laboratory panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct LabPanelControls {
    pub westgard_qc_passed: bool,
    pub pathologist_verified: bool,
    pub critical_readback_recorded: bool,
}

/// Full input to [`evaluate_lab_dispatch`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabDispatchInput {
    pub controls: LabPanelControls,
    pub parameters: Vec<LabParameterObservation>,
}

/// Deterministic laboratory dispatch and autoverification outcome.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LabDispatchDecision {
    HardBlockedCriticalReadback,
    HoldWestgardQcFailed,
    HoldSpecimenInvalid,
    HoldDeltaCheckReview,
    HoldAbnormalPathologistReview,
    ManualPolicy,
    DraftDispatchAwaitingConfirm,
    AutoDispatchNormalAndQueueReview,
}

/// Complete laboratory dispatch evaluation returned to the workbench and audit log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabDispatchPlan {
    pub decision: LabDispatchDecision,
    pub policy_mode: AutonomyMode,
    pub hard_lock: Option<StatutoryHardLock>,
    pub critical_count: usize,
    pub abnormal_count: usize,
    pub delta_breach_count: usize,
    pub queue_zero_fee_review: bool,
    pub rationale: &'static str,
}

/// Returns `Some(delta_pct)` when `current_milli` shifts beyond `max_delta_pct` from `prior_milli`.
pub fn check_delta_breach(
    current_milli: i64,
    prior_milli: Option<i64>,
    max_delta_pct: Option<u16>,
) -> Option<u32> {
    let (Some(prior), Some(threshold)) = (prior_milli, max_delta_pct) else {
        return None;
    };
    let denom = prior.unsigned_abs();
    if denom == 0 {
        return if current_milli == 0 { None } else { Some(100) };
    }
    let diff = current_milli.abs_diff(prior);
    let pct = diff.saturating_mul(100) / denom;
    if pct > u64::from(threshold) {
        Some(u32::try_from(pct).unwrap_or(u32::MAX))
    } else {
        None
    }
}

/// Counts critical, invalid, abnormal, and delta-breach findings across bounded panel rows.
fn summarize_panel(params: &[LabParameterObservation]) -> (usize, usize, usize, usize) {
    let capped = &params[..params.len().min(MAX_PANEL_PARAMETERS)];
    let (mut crit, mut invalid, mut abnormal, mut delta) = (0, 0, 0, 0);
    for p in capped {
        match p.flag {
            LabResultFlag::CriticalPanic => crit += 1,
            LabResultFlag::SpecimenInvalid => invalid += 1,
            LabResultFlag::AbnormalHighLow => abnormal += 1,
            LabResultFlag::Normal => {}
        }
        if check_delta_breach(p.current_milli, p.prior_milli, p.max_delta_pct).is_some() {
            delta += 1;
        }
    }
    (crit, invalid, abnormal, delta)
}

/// Resolves the dispatch decision, hard lock, review queue flag, and rationale for a summarized panel.
fn decide_lab_dispatch(
    mode: AutonomyMode,
    controls: LabPanelControls,
    empty: bool,
    counts: (usize, usize, usize, usize),
) -> (
    LabDispatchDecision,
    Option<StatutoryHardLock>,
    bool,
    &'static str,
) {
    use LabDispatchDecision as D;
    let (crit, invalid, abnormal, delta) = counts;
    if crit > 0 && !controls.critical_readback_recorded {
        (
            D::HardBlockedCriticalReadback,
            Some(StatutoryHardLock::CriticalLabValue),
            false,
            "critical panic value requires documented clinician read-back",
        )
    } else if !controls.westgard_qc_passed {
        (D::HoldWestgardQcFailed, None, false, "Westgard QC failed")
    } else if invalid > 0 || empty {
        (
            D::HoldSpecimenInvalid,
            None,
            false,
            "invalid or empty specimen",
        )
    } else if delta > 0 && !controls.pathologist_verified {
        (
            D::HoldDeltaCheckReview,
            None,
            false,
            "delta check exceeded; verify sample",
        )
    } else if (abnormal > 0 || crit > 0) && !controls.pathologist_verified {
        (
            D::HoldAbnormalPathologistReview,
            None,
            false,
            "abnormal panel requires sign-off",
        )
    } else if mode == AutonomyMode::Off {
        (D::ManualPolicy, None, false, "lab dispatch autonomy is Off")
    } else if mode == AutonomyMode::HandsFree && crit == 0 && abnormal == 0 && delta == 0 {
        (
            D::AutoDispatchNormalAndQueueReview,
            None,
            true,
            "normal panel auto-dispatched with zero-fee review queued",
        )
    } else {
        (
            D::DraftDispatchAwaitingConfirm,
            None,
            crit == 0 && abnormal == 0,
            "panel drafted for pathologist confirmation",
        )
    }
}

/// Evaluates whether a lab panel may auto-dispatch, draft-dispatch, or must hard-block.
pub fn evaluate_lab_dispatch(policy: &AutonomyPolicy, input: &LabDispatchInput) -> LabDispatchPlan {
    let mode = policy.mode_for(AutonomyModule::LabNormalDispatch);
    let counts = summarize_panel(&input.parameters);
    let (decision, hard_lock, queue_review, rationale) =
        decide_lab_dispatch(mode, input.controls, input.parameters.is_empty(), counts);
    LabDispatchPlan {
        decision,
        policy_mode: mode,
        hard_lock,
        critical_count: counts.0,
        abnormal_count: counts.2,
        delta_breach_count: counts.3,
        queue_zero_fee_review: queue_review,
        rationale,
    }
}
