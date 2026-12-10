//! Request and response contracts for AI Wave 2 endpoints
//! (`MB-258` TPA pre-auth scrub, `MB-259` IPD leakage audit, `MB-260` radiology draft).

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Request payload for `POST /api/ai/tpa-preauth-scrub` (`MB-258`).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct TpaPreauthScrubRequest {
    pub patient_id: Option<Uuid>,
    pub diagnosis_summary: String,
    pub icd10_codes: Vec<String>,
    pub proposed_procedure: String,
    pub room_category: Option<String>,
    pub policy_room_rent_cap_per_day: Option<f64>,
    pub selected_room_rate_per_day: Option<f64>,
    pub attached_documents: Vec<String>,
    pub hours_since_admission_or_request: Option<f64>,
    pub clinical_notes: Option<String>,
}

/// Structured pre-authorisation scrub report returned to the TPA desk (`MB-258`).
#[derive(Debug, Clone, Default, Deserialize, Serialize, JsonSchema)]
#[serde(default)]
pub(crate) struct PreauthScrubReport {
    pub readiness_score: u8,
    pub risk_level: String,
    pub missing_checklist_items: Vec<String>,
    pub room_rent_risk: Option<String>,
    pub irdai_sla_warning: Option<String>,
    pub medical_necessity_gaps: Vec<String>,
    pub suggested_justification: String,
    pub used_fallback: bool,
}

/// One performed clinical or operational event to reconcile against IPD invoice lines (`MB-259`).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct ClinicalChargeEvent {
    pub category: String,
    pub description: String,
    pub quantity: i64,
    pub performed_at: Option<String>,
}

/// Request payload for `POST /api/ai/ipd-leakage-audit` (`MB-259`).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct IpdLeakageAuditRequest {
    pub admission_id: Uuid,
    pub performed_events: Vec<ClinicalChargeEvent>,
    pub billed_items: Vec<String>,
}

/// One potentially unbilled inpatient clinical event flagged for billing desk review (`MB-259`).
#[derive(Debug, Clone, Default, Deserialize, Serialize, JsonSchema)]
#[serde(default)]
pub(crate) struct UnbilledLeakageItem {
    pub category: String,
    pub description: String,
    pub evidence: String,
    pub suggested_action: String,
    pub confidence: String,
}

/// Structured IPD pre-discharge revenue leakage report (`MB-259`).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct IpdLeakageAuditReport {
    pub admission_id: Uuid,
    pub flagged_items: Vec<UnbilledLeakageItem>,
    pub summary: String,
    pub total_checked_events: usize,
    pub used_fallback: bool,
}

/// Request payload for `POST /api/ai/radiology-draft` (`MB-260`).
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct RadiologyDraftRequest {
    pub patient_id: Option<Uuid>,
    pub modality: String,
    pub body_part: String,
    pub clinical_indication: Option<String>,
    pub is_obstetric: bool,
    pub findings_bullets: Vec<String>,
}

/// Structured radiology Findings + Impression draft (`MB-260`).
#[derive(Debug, Clone, Default, Deserialize, Serialize, JsonSchema)]
#[serde(default)]
pub(crate) struct RadiologyDraftResponse {
    pub findings: String,
    pub impression: String,
    pub recommendations: String,
    pub pcpndt_declaration: Option<String>,
    pub pcpndt_redacted_terms: Vec<String>,
    pub used_fallback: bool,
}
