//! HTTP endpoints exposing the deterministic [`medbrains_core::agentic`] engine for OPD.
//!
//! Stores per-hospital [`AutonomyPolicy`] in `tenant_settings` (`opd/agentic_policy`) through
//! `medbrains_kernel::config`, defaulting every module to fail-safe [`AutonomyMode::Off`].

use std::time::Instant;

use axum::extract::{State, rejection::JsonRejection};
use axum::{Extension, Json};
use medbrains_core::agentic::{
    AutonomyMode, AutonomyPolicy, OpdLifecycleDecision, OpdLifecycleInput, StatutoryHardLock,
    TriageAssessment, TriageVitalsInput, classify_triage, evaluate_opd_lifecycle,
};
use medbrains_core::agentic_telemetry::{
    AGENTIC_RUN_ENTITY_TYPE, AgenticObservabilitySummary, AgenticRunRecord, AgenticTraceEntry,
    lifecycle_telemetry_outcome, summarize_agentic_runs, triage_telemetry_outcome,
};
use medbrains_core::permissions;
use medbrains_kernel::{
    self as kernel, Actor,
    audit::{AuditEntry, AuditRow, list_by_entity_type},
    authz::permit,
    config as kcfg, require_permission, tenant_tx,
};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[cfg(test)]
#[path = "agentic_api_tests.rs"]
mod tests;

const SETTINGS_CATEGORY: &str = "opd";
const SETTINGS_KEY: &str = "agentic_policy";
const SETTINGS_PATH: &str = "opd/agentic_policy";

/// Describes an immovable clinical/statutory lock returned alongside the hospital policy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StatutoryLockDescriptor {
    pub lock: StatutoryHardLock,
    pub allows_hands_free: bool,
    pub basis: &'static str,
}

/// Response payload for `GET` and `PUT /api/opd/agentic/policy`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AgenticPolicyResponse {
    pub policy: AutonomyPolicy,
    pub statutory_locks: Vec<StatutoryLockDescriptor>,
}

/// Optional statutory override request rejected by the kernel to prove hard-lock enforcement.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct StatutoryUnlockAttempt {
    pub lock: StatutoryHardLock,
    pub requested: AutonomyMode,
}

/// Request payload for `PUT /api/opd/agentic/policy`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct UpdateAgenticPolicyRequest {
    pub policy: AutonomyPolicy,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub statutory_attempts: Vec<StatutoryUnlockAttempt>,
}

/// Client-supplied encounter snapshot for `POST /api/opd/agentic/lifecycle/evaluate`.
///
/// The active `policy_mode` is intentionally omitted so clients cannot spoof `HandsFree`;
/// the handler injects the hospital's authoritative `opd_lifecycle` setting from the database.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct EvaluateOpdLifecycleRequest {
    pub clinician_signed_off: bool,
    pub pending_lab_orders: u32,
    pub pending_radiology_orders: u32,
    pub pending_pharmacy_orders: u32,
    pub normal_diagnostic_results_arrived: bool,
    pub has_critical_lab_value: bool,
}

/// Response payload for `POST /api/opd/agentic/lifecycle/evaluate`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct EvaluateOpdLifecycleResponse {
    pub policy_mode: AutonomyMode,
    pub decision: OpdLifecycleDecision,
}

/// Returns descriptors for all five immovable statutory hard locks.
pub fn statutory_lock_descriptors() -> Vec<StatutoryLockDescriptor> {
    [
        StatutoryHardLock::ControlledSubstanceDispense,
        StatutoryHardLock::StatutoryDiagnosticForm,
        StatutoryHardLock::BloodCrossmatch,
        StatutoryHardLock::CriticalLabValue,
        StatutoryHardLock::ClinicalSignOff,
    ]
    .into_iter()
    .map(|lock| StatutoryLockDescriptor {
        lock,
        allows_hands_free: lock.allows_hands_free(),
        basis: lock.statutory_basis(),
    })
    .collect()
}

/// Parses a stored `tenant_settings` JSON value into [`AutonomyPolicy`], failing safe to `Off`.
pub fn parse_policy_or_default(stored: Option<Value>) -> AutonomyPolicy {
    stored
        .and_then(|val| serde_json::from_value::<AutonomyPolicy>(val).ok())
        .unwrap_or_default()
}

/// Validates that no requested statutory lock attempts to enable [`AutonomyMode::HandsFree`].
pub fn reject_statutory_unlock_attempts(
    attempts: &[StatutoryUnlockAttempt],
) -> Result<(), AppError> {
    for attempt in attempts {
        AutonomyPolicy::try_unlock_statutory(attempt.lock, attempt.requested)
            .map_err(|err| AppError::BadRequest(err.to_string()))?;
    }
    Ok(())
}

/// Evaluates an OPD encounter snapshot using the server's authoritative `opd_lifecycle` mode.
pub const fn evaluate_with_server_policy(
    policy: &AutonomyPolicy,
    req: &EvaluateOpdLifecycleRequest,
) -> EvaluateOpdLifecycleResponse {
    let input = OpdLifecycleInput {
        policy_mode: policy.opd_lifecycle,
        clinician_signed_off: req.clinician_signed_off,
        pending_lab_orders: req.pending_lab_orders,
        pending_radiology_orders: req.pending_radiology_orders,
        pending_pharmacy_orders: req.pending_pharmacy_orders,
        normal_diagnostic_results_arrived: req.normal_diagnostic_results_arrived,
        has_critical_lab_value: req.has_critical_lab_value,
    };
    EvaluateOpdLifecycleResponse {
        policy_mode: policy.opd_lifecycle,
        decision: evaluate_opd_lifecycle(&input),
    }
}

/// `GET /api/opd/agentic/policy` — returns the hospital's per-module autonomy policy and hard locks.
pub async fn get_agentic_policy(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<AgenticPolicyResponse>, AppError> {
    require_permission(&claims, permissions::opd::queue::VIEW)?;
    let mut tx = kernel::begin(&state.db, Actor::from_claims(&claims)).await?;
    let stored = kernel::config::get(&mut tx, SETTINGS_PATH).await?;
    tx.commit().await?;
    Ok(Json(AgenticPolicyResponse {
        policy: parse_policy_or_default(stored),
        statutory_locks: statutory_lock_descriptors(),
    }))
}

/// `PUT /api/opd/agentic/policy` — updates the hospital's autonomy policy with audited persistence.
pub async fn update_agentic_policy(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<UpdateAgenticPolicyRequest>,
) -> Result<Json<AgenticPolicyResponse>, AppError> {
    let p = permit(&claims, permissions::admin::settings::general::MANAGE)?;
    reject_statutory_unlock_attempts(&body.statutory_attempts)?;
    let serialized = serde_json::to_value(body.policy)
        .map_err(|err| AppError::Internal(format!("serialize agentic policy: {err}")))?;
    let mut tx = tenant_tx(&state.db, &p).await?;
    kcfg::upsert_setting_audited(
        &mut tx,
        Actor::from_claims(&claims),
        (SETTINGS_CATEGORY, SETTINGS_KEY),
        &serialized,
        body.reason.as_deref(),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(AgenticPolicyResponse {
        policy: body.policy,
        statutory_locks: statutory_lock_descriptors(),
    }))
}

/// Converts elapsed wall time to saturated millisecond latency for run telemetry.
fn elapsed_ms(started: Instant) -> u32 {
    u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX)
}

/// Appends one structured [`AgenticRunRecord`] to the tenant's hash-chained audit log.
async fn record_agentic_run(
    tx: &mut kernel::Tx,
    record: &AgenticRunRecord,
) -> Result<(), AppError> {
    let payload = serde_json::to_value(record)
        .map_err(|err| AppError::Internal(format!("serialize agentic run: {err}")))?;
    let actor = tx.actor();
    let entry = AuditEntry {
        tenant_id: actor.tenant_id,
        user_id: Some(actor.user_id),
        action: &record.action,
        entity_type: AGENTIC_RUN_ENTITY_TYPE,
        entity_id: None,
        old_values: None,
        new_values: Some(&payload),
        ip_address: None,
    };
    kernel::audit(tx, &entry).await?;
    Ok(())
}

/// Parses raw kernel [`AuditRow`]s into typed [`AgenticTraceEntry`] records, skipping malformed rows.
pub fn parse_trace_entries(rows: Vec<AuditRow>) -> Vec<AgenticTraceEntry> {
    rows.into_iter()
        .filter_map(|row| {
            let record: AgenticRunRecord = serde_json::from_value(row.new_values?).ok()?;
            Some(AgenticTraceEntry {
                id: row.id,
                created_at: row.created_at,
                actor_id: row.user_id,
                record,
            })
        })
        .collect()
}

/// `POST /api/opd/agentic/triage/classify` — validates vitals, classifies acuity, and logs run telemetry.
pub async fn classify_opd_triage(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    body: Result<Json<TriageVitalsInput>, JsonRejection>,
) -> Result<Json<TriageAssessment>, AppError> {
    require_permission(&claims, permissions::opd::vitals::CREATE)?;
    let started = Instant::now();
    let Json(body) = body?;
    let assessment = classify_triage(&body).map_err(|err| AppError::BadRequest(err.to_string()))?;
    let mut tx = kernel::begin(&state.db, Actor::from_claims(&claims)).await?;
    let policy = parse_policy_or_default(kernel::config::get(&mut tx, SETTINGS_PATH).await?);
    let record = AgenticRunRecord {
        module_key: "triage_vitals".to_owned(),
        action: "opd.triage.classify".to_owned(),
        autonomy_mode: policy.triage_vitals,
        outcome: triage_telemetry_outcome(assessment.acuity),
        statutory_lock: None,
        model_provider: "deterministic_rust".to_owned(),
        latency_ms: elapsed_ms(started),
        input_tokens: 0,
        output_tokens: 0,
        rationale: assessment.reason.to_owned(),
    };
    record_agentic_run(&mut tx, &record).await?;
    tx.commit().await?;
    Ok(Json(assessment))
}

/// `POST /api/opd/agentic/lifecycle/evaluate` — evaluates OPD lifecycle and logs hash-chained telemetry.
pub async fn evaluate_opd_lifecycle_endpoint(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<EvaluateOpdLifecycleRequest>,
) -> Result<Json<EvaluateOpdLifecycleResponse>, AppError> {
    require_permission(&claims, permissions::opd::queue::VIEW)?;
    let started = Instant::now();
    let mut tx = kernel::begin(&state.db, Actor::from_claims(&claims)).await?;
    let policy = parse_policy_or_default(kernel::config::get(&mut tx, SETTINGS_PATH).await?);
    let resp = evaluate_with_server_policy(&policy, &body);
    let (outcome, statutory_lock) = lifecycle_telemetry_outcome(resp.decision);
    let record = AgenticRunRecord {
        module_key: "opd_lifecycle".to_owned(),
        action: "opd.lifecycle.evaluate".to_owned(),
        autonomy_mode: resp.policy_mode,
        outcome,
        statutory_lock,
        model_provider: "deterministic_rust".to_owned(),
        latency_ms: elapsed_ms(started),
        input_tokens: 0,
        output_tokens: 0,
        rationale: format!("{:?}", resp.decision),
    };
    record_agentic_run(&mut tx, &record).await?;
    tx.commit().await?;
    Ok(Json(resp))
}

/// `GET /api/opd/agentic/observability` — returns bounded tenant-scoped agentic telemetry summary.
pub async fn get_agentic_observability(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<AgenticObservabilitySummary>, AppError> {
    require_permission(&claims, permissions::opd::queue::VIEW)?;
    let mut tx = kernel::begin(&state.db, Actor::from_claims(&claims)).await?;
    let rows = list_by_entity_type(&mut tx, AGENTIC_RUN_ENTITY_TYPE, 200).await?;
    tx.commit().await?;
    let entries = parse_trace_entries(rows);
    Ok(Json(summarize_agentic_runs(&entries)))
}
