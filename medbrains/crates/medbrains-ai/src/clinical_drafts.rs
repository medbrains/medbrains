//! Wave 1 clinical AI draft & brief endpoints (`discharge-summary-draft`, `visit-brief`, `ur/extract`).
//! Strictly draft-only: enforces `cfg.enabled`, ReBAC, MHCA withholding, and fail-closed redaction.

use std::fmt::Write as _;
use std::time::Duration;

use axum::{
    Extension, Json,
    extract::{Path, State},
    routing::post,
};
use medbrains_core::ai_redact::Redacted;
use medbrains_core::permissions;
use medbrains_kernel::authz::{Relation, Resource, authorize, authz_context, collapse, permit};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;
use medbrains_server_services::llm;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{fetch_patient_grounding_for, redaction};

const DRAFT_TIMEOUT: Duration = Duration::from_secs(35);

const DISCHARGE_PREAMBLE: &str = "You draft a concise, strictly factual hospital discharge summary \
from redacted inpatient clinical records. Use ONLY facts present in the provided record. Never \
invent findings, procedures, medications, or dates. If a required section has no evidence in the \
record, leave that field empty and list the section name in missing_items. Keep all placeholders \
such as [PERSON_1] intact.";

const BRIEF_PREAMBLE: &str = "You write a 15-second pre-visit clinical brief for an OPD clinician \
from redacted patient chart grounding. Return a 1-sentence headline, 3 to 5 concise factual \
bullets (active problems, current medications, notable lab trends), and any urgent watch_outs \
(allergies, abnormal labs). Use ONLY provided facts; never invent diagnoses or advice.";

const UR_PREAMBLE: &str = "You assist a hospital Utilization Review nurse by extracting clinical \
necessity evidence from redacted inpatient records. Summarize severity_factors (abnormal vitals, \
labs, diagnoses) and intensity_factors (IV medications, monitoring, procedures), write a concise \
clinical_summary justification, and set recommended_action strictly to one of: continue_stay, \
step_down, discharge_ready, or peer_review. Use ONLY provided facts.";

/// Structured draft for IPD Discharge Summary (fills editable form fields only).
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
#[serde(default)]
pub(crate) struct DischargeSummaryDraft {
    pub final_diagnosis: String,
    pub condition_at_discharge: String,
    pub course_in_hospital: String,
    pub treatment_given: String,
    pub investigation_summary: String,
    pub follow_up_instructions: String,
    pub dietary_advice: String,
    pub activity_restrictions: String,
    pub warning_signs: String,
    pub missing_items: Vec<String>,
}

/// Structured 15-second OPD pre-visit clinical brief.
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
#[serde(default)]
pub(crate) struct OpdVisitBrief {
    pub headline: String,
    pub bullets: Vec<String>,
    pub watch_outs: Vec<String>,
    pub restricted_entries_not_shown: usize,
}

/// Structured Utilization Review clinical necessity extraction.
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
#[serde(default)]
pub(crate) struct UrAiExtraction {
    pub clinical_summary: String,
    pub recommended_action: String,
    pub severity_factors: Vec<String>,
    pub intensity_factors: Vec<String>,
}

/// Mounted Wave 1 clinical AI draft routes.
pub(crate) fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route(
            "/api/ai/ipd/admissions/{id}/discharge-summary-draft",
            post(draft_discharge_summary),
        )
        .route(
            "/api/ai/opd/patients/{id}/visit-brief",
            post(opd_visit_brief),
        )
        .route(
            "/api/ai/utilization-review/reviews/{id}/extract",
            post(extract_ur_review),
        )
}

/// Loads tenant AI config and refuses when the hospital's AI switch is off.
async fn require_enabled_cfg(
    state: &AppState,
    tenant_id: &Uuid,
) -> Result<llm::AiConfig, AppError> {
    let cfg = llm::resolve_config(state, tenant_id).await?;
    if !cfg.enabled {
        return Err(AppError::ForbiddenReason(
            "AI is switched off for this hospital.".to_owned(),
        ));
    }
    Ok(cfg)
}

/// Runs a bounded structured extraction with timeout via the shared LLM gateway.
async fn run_draft<T>(
    cfg: &llm::AiConfig,
    preamble: &Redacted,
    prompt: &Redacted,
) -> Result<T, AppError>
where
    T: JsonSchema + serde::de::DeserializeOwned + Serialize + Send + Sync + 'static,
{
    tokio::time::timeout(DRAFT_TIMEOUT, llm::extract_with::<T>(cfg, preamble, prompt))
        .await
        .map_err(|_| AppError::ServiceUnavailable("AI draft timed out; try again.".to_owned()))?
}

/// Verifies caller has ReBAC viewer access to a patient via the kernel facade.
async fn require_patient_viewer(
    state: &AppState,
    claims: &Claims,
    patient_id: Uuid,
) -> Result<(), AppError> {
    let ctx = authz_context(claims);
    let outcome = authorize(
        state.authz.as_ref(),
        &ctx,
        Relation::Viewer,
        Resource {
            kind: "patient",
            id: patient_id,
        },
    )
    .await;
    collapse(outcome)?;
    Ok(())
}

/// Compact clinical context gathered from one IPD admission for drafting.
struct AdmissionContext {
    patient_id: Uuid,
    text: String,
}

/// Loads bounded admission notes, MAR entries, and patient grounding in one tx.
async fn load_admission_context(
    state: &AppState,
    claims: &Claims,
    admission_id: Uuid,
) -> Result<AdmissionContext, AppError> {
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(claims)).await?;
    let row = sqlx::query_as::<_, (Uuid, Option<String>, Option<String>)>(
        "SELECT patient_id, admission_type::text, provisional_diagnosis \
         FROM admissions WHERE id = $1 AND tenant_id = $2",
    )
    .bind(admission_id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError::NotFound)?;
    let (patient_id, adm_type, prov_dx) = row;

    require_patient_viewer(state, claims, patient_id).await?;
    let grounding = fetch_patient_grounding_for(&mut *tx, claims, patient_id).await?;

    let notes = sqlx::query_as::<_, (chrono::NaiveDate, Option<String>, Option<String>, Option<String>)>(
        "SELECT note_date, subjective, assessment, plan FROM ipd_progress_notes \
         WHERE admission_id = $1 AND tenant_id = $2 ORDER BY note_date DESC, created_at DESC LIMIT 20",
    )
    .bind(admission_id)
    .bind(claims.tenant_id)
    .fetch_all(&mut *tx)
    .await?;

    let meds = sqlx::query_as::<_, (String, String, String)>(
        "SELECT DISTINCT drug_name, dose, route FROM ipd_medication_administration \
         WHERE admission_id = $1 AND tenant_id = $2 ORDER BY drug_name LIMIT 30",
    )
    .bind(admission_id)
    .bind(claims.tenant_id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;

    let text = format_admission_context(adm_type, prov_dx, &grounding, &notes, &meds);
    Ok(AdmissionContext { patient_id, text })
}

/// Formats admission facts into a clean plain-text prompt prior to redaction.
fn format_admission_context(
    adm_type: Option<String>,
    prov_dx: Option<String>,
    g: &crate::Grounding,
    notes: &[(
        chrono::NaiveDate,
        Option<String>,
        Option<String>,
        Option<String>,
    )],
    meds: &[(String, String, String)],
) -> String {
    let mut out = String::new();
    let _ = writeln!(
        out,
        "Admission type: {}",
        adm_type.as_deref().unwrap_or("IPD")
    );
    if let Some(dx) = prov_dx {
        let _ = writeln!(out, "Provisional diagnosis: {dx}");
    }
    if !g.active_problems.is_empty() {
        let _ = writeln!(out, "Diagnoses: {}", g.active_problems.join("; "));
    }
    if !g.allergies.is_empty() {
        let _ = writeln!(out, "Allergies: {}", g.allergies.join(", "));
    }
    if !meds.is_empty() {
        let _ = writeln!(out, "Inpatient medications:");
        for (drug, dose, route) in meds {
            let _ = writeln!(out, "- {drug} {dose} ({route})");
        }
    }
    if !g.recent_lab_results.is_empty() {
        let _ = writeln!(out, "Recent labs:");
        for lab in g.recent_lab_results.iter().take(20) {
            let flag = lab.flag.as_deref().unwrap_or("");
            let unit = lab.unit.as_deref().unwrap_or("");
            let _ = writeln!(out, "- {}: {} {} {}", lab.parameter, lab.value, unit, flag);
        }
    }
    if !notes.is_empty() {
        let _ = writeln!(out, "Progress notes (most recent first):");
        for (date, subj, assess, plan) in notes {
            let s = subj.as_deref().unwrap_or("-");
            let a = assess.as_deref().unwrap_or("-");
            let p = plan.as_deref().unwrap_or("-");
            let _ = writeln!(out, "- [{date}] S: {s} | A: {a} | P: {p}");
        }
    }
    out
}

/// `POST /api/ai/ipd/admissions/{id}/discharge-summary-draft`
async fn draft_discharge_summary(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(admission_id): Path<Uuid>,
) -> Result<Json<DischargeSummaryDraft>, AppError> {
    let _ = permit(&claims, permissions::ai::assistant::USE)?;
    let _ = permit(&claims, permissions::ipd::discharge_summary::CREATE)?;
    let cfg = require_enabled_cfg(&state, &claims.tenant_id).await?;
    let ctx = load_admission_context(&state, &claims, admission_id).await?;
    let mut session = redaction::session_for(&state, &claims, Some(ctx.patient_id), None).await?;
    let redacted = session
        .redact(&ctx.text)
        .map_err(|e| llm::unsafe_to_send(&e))?;
    let pre = Redacted::fixed(DISCHARGE_PREAMBLE);
    let mut draft = run_draft::<DischargeSummaryDraft>(&cfg, &pre, &redacted).await?;
    for f in [
        &mut draft.final_diagnosis,
        &mut draft.condition_at_discharge,
        &mut draft.course_in_hospital,
        &mut draft.treatment_given,
        &mut draft.investigation_summary,
        &mut draft.follow_up_instructions,
        &mut draft.dietary_advice,
        &mut draft.activity_restrictions,
        &mut draft.warning_signs,
    ] {
        *f = session.rehydrate(f);
    }
    Ok(Json(draft))
}

/// `POST /api/ai/opd/patients/{id}/visit-brief`
async fn opd_visit_brief(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(patient_id): Path<Uuid>,
) -> Result<Json<OpdVisitBrief>, AppError> {
    let _ = permit(&claims, permissions::ai::assistant::USE)?;
    let _ = permit(&claims, permissions::patients::VIEW)?;
    let cfg = require_enabled_cfg(&state, &claims.tenant_id).await?;
    require_patient_viewer(&state, &claims, patient_id).await?;

    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let g = fetch_patient_grounding_for(&mut *tx, &claims, patient_id).await?;
    tx.commit().await?;

    let raw = format_admission_context(None, None, &g, &[], &[]);
    let mut session = redaction::session_for(&state, &claims, Some(patient_id), None).await?;
    let redacted = session.redact(&raw).map_err(|e| llm::unsafe_to_send(&e))?;
    let pre = Redacted::fixed(BRIEF_PREAMBLE);
    let mut brief = run_draft::<OpdVisitBrief>(&cfg, &pre, &redacted).await?;
    brief.headline = session.rehydrate(&brief.headline);
    brief.bullets = brief.bullets.iter().map(|b| session.rehydrate(b)).collect();
    brief.watch_outs = brief
        .watch_outs
        .iter()
        .map(|w| session.rehydrate(w))
        .collect();
    brief.restricted_entries_not_shown = g.restricted_entries_not_shown;
    Ok(Json(brief))
}

/// `POST /api/ai/utilization-review/reviews/{id}/extract`
async fn extract_ur_review(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(review_id): Path<Uuid>,
) -> Result<Json<UrAiExtraction>, AppError> {
    let _ = permit(&claims, permissions::ai::assistant::USE)?;
    let _ = permit(&claims, permissions::ur::reviews::UPDATE)?;
    let cfg = require_enabled_cfg(&state, &claims.tenant_id).await?;

    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let admission_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT admission_id FROM utilization_reviews \
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL",
    )
    .bind(review_id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError::NotFound)?;
    tx.commit().await?;

    let ctx = load_admission_context(&state, &claims, admission_id).await?;
    let mut session = redaction::session_for(&state, &claims, Some(ctx.patient_id), None).await?;
    let redacted = session
        .redact(&ctx.text)
        .map_err(|e| llm::unsafe_to_send(&e))?;
    let pre = Redacted::fixed(UR_PREAMBLE);
    let mut out = run_draft::<UrAiExtraction>(&cfg, &pre, &redacted).await?;
    out.clinical_summary = session.rehydrate(&out.clinical_summary);
    out.recommended_action = match out.recommended_action.trim() {
        "continue_stay" | "step_down" | "discharge_ready" | "peer_review" => {
            out.recommended_action.trim().to_owned()
        }
        _ => "continue_stay".to_owned(),
    };
    Ok(Json(out))
}
