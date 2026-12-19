#![cfg(test)]

use chrono::Utc;
use uuid::Uuid;

use crate::agentic::{AutonomyMode, OpdLifecycleDecision, StatutoryHardLock, TriageAcuity};
use crate::agentic_telemetry::{
    AgenticRunOutcome, AgenticRunRecord, AgenticTraceEntry, MAX_RECENT_TRACES,
    lifecycle_telemetry_outcome, summarize_agentic_runs, triage_telemetry_outcome,
};

/// Builds a synthetic trace entry for deterministic observability aggregation tests.
fn sample_trace(
    module_key: &str,
    outcome: AgenticRunOutcome,
    latency_ms: u32,
    tokens: (u32, u32),
) -> AgenticTraceEntry {
    AgenticTraceEntry {
        id: Uuid::new_v4(),
        created_at: Utc::now(),
        actor_id: Some(Uuid::new_v4()),
        record: AgenticRunRecord {
            module_key: module_key.to_owned(),
            action: format!("{module_key}.evaluate"),
            autonomy_mode: AutonomyMode::DraftAndConfirm,
            outcome,
            statutory_lock: None,
            model_provider: "deterministic_rust".to_owned(),
            latency_ms,
            input_tokens: tokens.0,
            output_tokens: tokens.1,
            rationale: "test".to_owned(),
        },
    }
}

#[test]
fn empty_runs_produce_zeroed_summary() {
    let summary = summarize_agentic_runs(&[]);
    assert_eq!(summary.total_runs, 0);
    assert_eq!(summary.p95_latency_ms, 0);
    assert_eq!(summary.total_tokens, 0);
    assert!(summary.by_module.is_empty());
    assert!(summary.recent_traces.is_empty());
}

#[test]
fn aggregates_outcomes_per_module_tokens_and_p95_latency() {
    let entries = vec![
        sample_trace("opd_lifecycle", AgenticRunOutcome::AutoApplied, 10, (0, 0)),
        sample_trace(
            "opd_lifecycle",
            AgenticRunOutcome::StatutoryBlocked,
            50,
            (0, 0),
        ),
        sample_trace(
            "pharmacy_staging",
            AgenticRunOutcome::HitlApproved,
            120,
            (300, 100),
        ),
        sample_trace(
            "triage_vitals",
            AgenticRunOutcome::HitlDrafted,
            20,
            (50, 25),
        ),
        sample_trace("triage_vitals", AgenticRunOutcome::HitlRejected, 30, (0, 0)),
        sample_trace("triage_vitals", AgenticRunOutcome::Failed, 40, (0, 0)),
    ];
    let summary = summarize_agentic_runs(&entries);
    assert_eq!(summary.total_runs, 6);
    assert_eq!(summary.auto_applied, 1);
    assert_eq!(summary.statutory_blocked, 1);
    assert_eq!(summary.hitl_approved, 1);
    assert_eq!(summary.hitl_drafted, 1);
    assert_eq!(summary.hitl_rejected, 1);
    assert_eq!(summary.failed, 1);
    assert_eq!(summary.total_tokens, 475);
    assert_eq!(summary.p95_latency_ms, 120);
    assert_eq!(summary.by_module.len(), 3);
    assert_eq!(summary.by_module[0].module_key, "opd_lifecycle");
    assert_eq!(summary.by_module[1].module_key, "pharmacy_staging");
    assert_eq!(summary.by_module[2].module_key, "triage_vitals");
}

#[test]
fn recent_traces_are_capped_at_max_bound() {
    let entries: Vec<_> = (0..35)
        .map(|i| sample_trace("opd_lifecycle", AgenticRunOutcome::HitlDrafted, i, (0, 0)))
        .collect();
    let summary = summarize_agentic_runs(&entries);
    assert_eq!(summary.total_runs, 35);
    assert_eq!(summary.recent_traces.len(), MAX_RECENT_TRACES);
}

#[test]
fn lifecycle_and_triage_outcomes_preserve_statutory_locks() {
    assert_eq!(
        lifecycle_telemetry_outcome(OpdLifecycleDecision::HardBlockedCriticalAlert),
        (
            AgenticRunOutcome::StatutoryBlocked,
            Some(StatutoryHardLock::CriticalLabValue),
        )
    );
    assert_eq!(
        lifecycle_telemetry_outcome(OpdLifecycleDecision::AwaitingClinicianSignOff),
        (
            AgenticRunOutcome::StatutoryBlocked,
            Some(StatutoryHardLock::ClinicalSignOff),
        )
    );
    assert_eq!(
        lifecycle_telemetry_outcome(OpdLifecycleDecision::AutoCloseEncounter),
        (AgenticRunOutcome::AutoApplied, None)
    );
    assert_eq!(
        lifecycle_telemetry_outcome(OpdLifecycleDecision::DraftAutoClosePrompt),
        (AgenticRunOutcome::HitlDrafted, None)
    );
    assert_eq!(
        triage_telemetry_outcome(TriageAcuity::RedImmediate),
        AgenticRunOutcome::HitlDrafted
    );
}
