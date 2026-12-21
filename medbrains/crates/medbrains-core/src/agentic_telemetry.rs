//! Pure telemetry, session trace, and observability summaries for Agentic Hospital OS.
//!
//! Mirrors the `AgentCore` observability model (sessions, traces, latency, tokens, HITL
//! outcomes, and statutory block counts) without vendor lock-in. Runs are persisted via
//! the kernel's hash-chained `audit_log` under [`AGENTIC_RUN_ENTITY_TYPE`].

use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::agentic::{AutonomyMode, OpdLifecycleDecision, StatutoryHardLock, TriageAcuity};

/// Entity type tag stored in `audit_log.entity_type` for all agentic telemetry rows.
pub const AGENTIC_RUN_ENTITY_TYPE: &str = "agentic_run";

/// Maximum recent trace entries returned by observability summary endpoints.
pub const MAX_RECENT_TRACES: usize = 20;

/// Recorded outcome for a single agentic evaluation or action.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgenticRunOutcome {
    AutoApplied,
    HitlDrafted,
    HitlApproved,
    HitlRejected,
    StatutoryBlocked,
    Failed,
}

/// Structured telemetry payload persisted in the hash-chained audit log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgenticRunRecord {
    pub module_key: String,
    pub action: String,
    pub autonomy_mode: AutonomyMode,
    pub outcome: AgenticRunOutcome,
    pub statutory_lock: Option<StatutoryHardLock>,
    pub model_provider: String,
    pub latency_ms: u32,
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub rationale: String,
}

/// Persisted trace entry combining audit row metadata with the agentic run payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgenticTraceEntry {
    pub id: Uuid,
    pub created_at: DateTime<Utc>,
    pub actor_id: Option<Uuid>,
    pub record: AgenticRunRecord,
}

/// Per-module outcome breakdown inside [`AgenticObservabilitySummary`].
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct AgenticModuleSummary {
    pub module_key: String,
    pub total_runs: u32,
    pub auto_applied: u32,
    pub hitl_drafted: u32,
    pub hitl_approved: u32,
    pub hitl_rejected: u32,
    pub statutory_blocked: u32,
    pub failed: u32,
}

/// Aggregated tenant-scoped observability metrics and bounded recent traces.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct AgenticObservabilitySummary {
    pub total_runs: u32,
    pub auto_applied: u32,
    pub hitl_drafted: u32,
    pub hitl_approved: u32,
    pub hitl_rejected: u32,
    pub statutory_blocked: u32,
    pub failed: u32,
    pub p95_latency_ms: u32,
    pub total_tokens: u64,
    pub by_module: Vec<AgenticModuleSummary>,
    pub recent_traces: Vec<AgenticTraceEntry>,
}

/// Maps an [`OpdLifecycleDecision`] to its telemetry outcome and optional statutory lock.
pub const fn lifecycle_telemetry_outcome(
    decision: OpdLifecycleDecision,
) -> (AgenticRunOutcome, Option<StatutoryHardLock>) {
    match decision {
        OpdLifecycleDecision::HardBlockedCriticalAlert => (
            AgenticRunOutcome::StatutoryBlocked,
            Some(StatutoryHardLock::CriticalLabValue),
        ),
        OpdLifecycleDecision::AwaitingClinicianSignOff => (
            AgenticRunOutcome::StatutoryBlocked,
            Some(StatutoryHardLock::ClinicalSignOff),
        ),
        OpdLifecycleDecision::AutoCloseEncounter => (AgenticRunOutcome::AutoApplied, None),
        OpdLifecycleDecision::DraftAutoClosePrompt
        | OpdLifecycleDecision::StayOpenManual
        | OpdLifecycleDecision::HoldForDiagnostics
        | OpdLifecycleDecision::QueueZeroFeeReportReview
        | OpdLifecycleDecision::HoldForPharmacyDispense => (AgenticRunOutcome::HitlDrafted, None),
    }
}

/// Maps a [`TriageAcuity`] result to its telemetry outcome (Red escalations stay HITL-gated).
pub const fn triage_telemetry_outcome(acuity: TriageAcuity) -> AgenticRunOutcome {
    match acuity {
        TriageAcuity::RedImmediate | TriageAcuity::YellowUrgent | TriageAcuity::GreenRoutine => {
            AgenticRunOutcome::HitlDrafted
        }
    }
}

/// Increments the matching outcome counter on a module summary row.
const fn bump_outcome(row: &mut AgenticModuleSummary, outcome: AgenticRunOutcome) {
    row.total_runs = row.total_runs.saturating_add(1);
    match outcome {
        AgenticRunOutcome::AutoApplied => row.auto_applied = row.auto_applied.saturating_add(1),
        AgenticRunOutcome::HitlDrafted => row.hitl_drafted = row.hitl_drafted.saturating_add(1),
        AgenticRunOutcome::HitlApproved => row.hitl_approved = row.hitl_approved.saturating_add(1),
        AgenticRunOutcome::HitlRejected => row.hitl_rejected = row.hitl_rejected.saturating_add(1),
        AgenticRunOutcome::StatutoryBlocked => {
            row.statutory_blocked = row.statutory_blocked.saturating_add(1);
        }
        AgenticRunOutcome::Failed => row.failed = row.failed.saturating_add(1),
    }
}

/// Computes the nearest-rank 95th percentile latency in milliseconds.
fn p95_latency(latencies: &mut [u32]) -> u32 {
    if latencies.is_empty() {
        return 0;
    }
    latencies.sort_unstable();
    let rank = (latencies.len() * 95).div_ceil(100);
    latencies[rank.saturating_sub(1).min(latencies.len() - 1)]
}

/// Aggregates a slice of newest-first [`AgenticTraceEntry`] rows into an observability summary.
pub fn summarize_agentic_runs(entries: &[AgenticTraceEntry]) -> AgenticObservabilitySummary {
    let mut totals = AgenticModuleSummary::default();
    let mut by_mod: BTreeMap<String, AgenticModuleSummary> = BTreeMap::new();
    let mut latencies = Vec::with_capacity(entries.len());
    let mut total_tokens: u64 = 0;

    for entry in entries {
        let rec = &entry.record;
        bump_outcome(&mut totals, rec.outcome);
        let mod_row =
            by_mod
                .entry(rec.module_key.clone())
                .or_insert_with(|| AgenticModuleSummary {
                    module_key: rec.module_key.clone(),
                    ..AgenticModuleSummary::default()
                });
        bump_outcome(mod_row, rec.outcome);
        latencies.push(rec.latency_ms);
        total_tokens = total_tokens
            .saturating_add(u64::from(rec.input_tokens))
            .saturating_add(u64::from(rec.output_tokens));
    }

    AgenticObservabilitySummary {
        total_runs: totals.total_runs,
        auto_applied: totals.auto_applied,
        hitl_drafted: totals.hitl_drafted,
        hitl_approved: totals.hitl_approved,
        hitl_rejected: totals.hitl_rejected,
        statutory_blocked: totals.statutory_blocked,
        failed: totals.failed,
        p95_latency_ms: p95_latency(&mut latencies),
        total_tokens,
        by_module: by_mod.into_values().collect(),
        recent_traces: entries.iter().take(MAX_RECENT_TRACES).cloned().collect(),
    }
}
