#![cfg(test)]
//! Unit tests for [`crate::agentic_api`] fail-safe defaults, lock refusal, and server-side policy authority.

use super::{
    EvaluateOpdLifecycleRequest, StatutoryUnlockAttempt, evaluate_with_server_policy,
    parse_policy_or_default, reject_statutory_unlock_attempts, statutory_lock_descriptors,
};
use medbrains_core::agentic::{
    AutonomyMode, AutonomyModule, AutonomyPolicy, OpdLifecycleDecision, StatutoryHardLock,
};
use serde_json::json;

/// Verifies absent, null, or malformed stored JSON fails safe to all modules `Off`.
#[test]
fn parse_policy_fails_safe_to_off_on_missing_or_corrupt_json() {
    for raw in [
        None,
        Some(json!(null)),
        Some(json!("corrupt")),
        Some(json!({"opd_lifecycle": "NotAMode"})),
    ] {
        let policy = parse_policy_or_default(raw);
        assert_eq!(policy, AutonomyPolicy::new());
    }
}

/// Verifies partial stored JSON preserves configured modules and defaults omitted ones to `Off`.
#[test]
fn parse_policy_preserves_partial_settings_and_defaults_omitted_to_off() {
    let policy = parse_policy_or_default(Some(json!({
        "opd_lifecycle": "HandsFree",
        "triage_vitals": "DraftAndConfirm"
    })));
    assert_eq!(
        policy.mode_for(AutonomyModule::OpdLifecycle),
        AutonomyMode::HandsFree
    );
    assert_eq!(
        policy.mode_for(AutonomyModule::TriageVitals),
        AutonomyMode::DraftAndConfirm
    );
    assert_eq!(
        policy.mode_for(AutonomyModule::RegistrationIntake),
        AutonomyMode::Off
    );
}

/// Verifies all five statutory hard locks are reported with `allows_hands_free == false`.
#[test]
fn statutory_lock_descriptors_cover_all_five_immovable_locks() {
    let locks = statutory_lock_descriptors();
    assert_eq!(locks.len(), 5);
    for desc in locks {
        assert!(!desc.allows_hands_free);
        assert_ne!(desc.basis, "");
    }
}

/// Verifies any request attempting to unlock a statutory lock in `HandsFree` is refused.
#[test]
fn reject_statutory_unlock_attempts_blocks_hands_free_and_allows_hitl() {
    let ok_attempts = [StatutoryUnlockAttempt {
        lock: StatutoryHardLock::ClinicalSignOff,
        requested: AutonomyMode::DraftAndConfirm,
    }];
    assert!(reject_statutory_unlock_attempts(&ok_attempts).is_ok());

    let bad_attempts = [StatutoryUnlockAttempt {
        lock: StatutoryHardLock::ControlledSubstanceDispense,
        requested: AutonomyMode::HandsFree,
    }];
    assert!(reject_statutory_unlock_attempts(&bad_attempts).is_err());
}

/// Verifies server policy mode controls lifecycle transitions and critical alerts override all modes.
#[test]
fn evaluate_with_server_policy_enforces_authoritative_hospital_mode() {
    let req = EvaluateOpdLifecycleRequest {
        clinician_signed_off: true,
        pending_lab_orders: 0,
        pending_radiology_orders: 0,
        pending_pharmacy_orders: 0,
        normal_diagnostic_results_arrived: false,
        has_critical_lab_value: false,
    };

    let off_res = evaluate_with_server_policy(&AutonomyPolicy::new(), &req);
    assert_eq!(off_res.policy_mode, AutonomyMode::Off);
    assert_eq!(off_res.decision, OpdLifecycleDecision::StayOpenManual);

    let mut hands_free = AutonomyPolicy::new();
    hands_free.set_module_mode(AutonomyModule::OpdLifecycle, AutonomyMode::HandsFree);
    let auto_res = evaluate_with_server_policy(&hands_free, &req);
    assert_eq!(auto_res.policy_mode, AutonomyMode::HandsFree);
    assert_eq!(auto_res.decision, OpdLifecycleDecision::AutoCloseEncounter);

    let critical_req = EvaluateOpdLifecycleRequest {
        has_critical_lab_value: true,
        ..req
    };
    let crit_res = evaluate_with_server_policy(&hands_free, &critical_req);
    assert_eq!(
        crit_res.decision,
        OpdLifecycleDecision::HardBlockedCriticalAlert
    );
}
