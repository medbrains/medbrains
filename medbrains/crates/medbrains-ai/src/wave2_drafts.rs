//! Wave 2 clinical & revenue AI draft endpoints (`MB-258`, `MB-259`, `MB-260`).
//!
//! Strictly draft-only and clinician-in-the-loop:
//! - Enforces hospital `cfg.enabled` kill-switch
//! - Enforces RBAC + patient ReBAC
//! - Redacts PII/PHI fail-closed before any cloud LLM prompt
//! - Falls back cleanly to deterministic clinical/regulatory heuristics when offline/unavailable

use std::fmt::Write as _;
use std::time::Duration;

use axum::{Extension, Json, extract::State, routing::post};
use medbrains_core::ai_redact::Redacted;
use medbrains_core::permissions;
use medbrains_kernel::authz::{Relation, Resource, authorize, authz_context, collapse, permit};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;
use medbrains_server_services::llm;
use uuid::Uuid;

use crate::redaction;
use crate::wave2_heuristics::{audit_ipd_leakage_heuristic, build_preauth_scrub_heuristic};
use crate::wave2_pcpndt::{
    build_radiology_draft_heuristic, enforce_pcpndt_guardrail, is_obstetric_ultrasound,
    scrub_pcpndt_text,
};
use crate::wave2_types::{
    ClinicalChargeEvent, IpdLeakageAuditReport, IpdLeakageAuditRequest, PreauthScrubReport,
    RadiologyDraftRequest, RadiologyDraftResponse, TpaPreauthScrubRequest,
};

const DRAFT_TIMEOUT: Duration = Duration::from_secs(30);

const PREAUTH_PREAMBLE: &str = "You scrub an Indian hospital TPA cashless pre-authorisation \
packet from redacted facts. Return concise missing_checklist_items, medical_necessity_gaps, and \
an editable suggested_justification citing only provided clinical facts. Never invent diagnoses \
or dates. Keep all placeholders like [PERSON_1] intact.";

const RADIOLOGY_PREAMBLE: &str = "You expand brief radiologist dictation bullets into a structured \
Findings, Impression, and Recommendations draft. Use ONLY provided facts. For obstetric ultrasound, \
NEVER mention, infer, or disclose fetal sex or genitalia under Indian PC-PNDT law.";

/// Mounted Wave 2 AI endpoints (`MB-258`, `MB-259`, `MB-260`).
pub(crate) fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/ai/tpa-preauth-scrub", post(tpa_preauth_scrub))
        .route("/api/ai/ipd-leakage-audit", post(ipd_leakage_audit))
        .route("/api/ai/radiology-draft", post(radiology_draft))
}

/// Loads tenant AI config and refuses cleanly when the hospital's AI switch is off.
async fn require_enabled_cfg(
    state: &AppState,
    tenant_id: &Uuid,
) -> Result<llm::AiConfig, AppError> {
    let cfg = llm::resolve_config(state, tenant_id).await?;
    if !cfg.enabled {
        return Err(AppError::ServiceUnavailable(
            "AI is switched off for this hospital.".to_owned(),
        ));
    }
    Ok(cfg)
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

/// Attempts bounded structured LLM extraction; returns `None` when provider is unavailable so
/// deterministic clinical heuristics can fulfill the draft safely.
async fn try_llm_extract<T>(
    cfg: &llm::AiConfig,
    preamble: &Redacted,
    prompt: &Redacted,
) -> Option<T>
where
    T: schemars::JsonSchema
        + serde::de::DeserializeOwned
        + serde::Serialize
        + Send
        + Sync
        + 'static,
{
    match tokio::time::timeout(DRAFT_TIMEOUT, llm::extract_with::<T>(cfg, preamble, prompt)).await {
        Ok(Ok(val)) => Some(val),
        Ok(Err(err)) => {
            tracing::warn!(error = %err, "Wave 2 AI LLM call fell back to deterministic heuristic");
            None
        }
        Err(_) => {
            tracing::warn!("Wave 2 AI LLM call timed out; falling back to deterministic heuristic");
            None
        }
    }
}

/// `POST /api/ai/tpa-preauth-scrub` (`MB-258`) — scrubs TPA pre-auth packet for medical necessity,
/// missing ICD-10/documents, room-rent cap & IRDAI 3-hour SLA risks.
async fn tpa_preauth_scrub(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(req): Json<TpaPreauthScrubRequest>,
) -> Result<Json<PreauthScrubReport>, AppError> {
    let _ = permit(&claims, permissions::ai::assistant::USE)?;
    let _ = permit(&claims, permissions::insurance::prior_auth::LIST)?;
    let cfg = require_enabled_cfg(&state, &claims.tenant_id).await?;
    if let Some(pid) = req.patient_id {
        require_patient_viewer(&state, &claims, pid).await?;
    }

    let baseline = build_preauth_scrub_heuristic(&req);
    let raw = format_preauth_prompt(&req);
    let mut session = redaction::session_for(&state, &claims, req.patient_id, None).await?;
    let redacted = session.redact(&raw).map_err(|e| llm::unsafe_to_send(&e))?;
    let pre = Redacted::fixed(PREAUTH_PREAMBLE);

    let Some(mut llm_report) = try_llm_extract::<PreauthScrubReport>(&cfg, &pre, &redacted).await
    else {
        return Ok(Json(baseline));
    };

    llm_report.suggested_justification = session.rehydrate(&llm_report.suggested_justification);
    merge_preauth_guardrails(&mut llm_report, baseline);
    Ok(Json(llm_report))
}

/// Formats TPA pre-auth fields into plain text for fail-closed PII/PHI redaction.
fn format_preauth_prompt(req: &TpaPreauthScrubRequest) -> String {
    let mut out = String::new();
    let _ = writeln!(out, "Diagnosis: {}", req.diagnosis_summary);
    let _ = writeln!(out, "ICD-10 codes: {}", req.icd10_codes.join(", "));
    let _ = writeln!(out, "Proposed procedure: {}", req.proposed_procedure);
    if let Some(room) = &req.room_category {
        let _ = writeln!(out, "Room category: {room}");
    }
    let _ = writeln!(
        out,
        "Attached documents: {}",
        req.attached_documents.join(", ")
    );
    if let Some(notes) = &req.clinical_notes {
        let _ = writeln!(out, "Clinical notes: {notes}");
    }
    out
}

/// Ensures deterministic room-rent cap, IRDAI SLA, and missing-doc checks are never dropped by LLM.
fn merge_preauth_guardrails(target: &mut PreauthScrubReport, baseline: PreauthScrubReport) {
    target.used_fallback = false;
    if target.room_rent_risk.is_none() {
        target.room_rent_risk = baseline.room_rent_risk;
    }
    if target.irdai_sla_warning.is_none() {
        target.irdai_sla_warning = baseline.irdai_sla_warning;
    }
    for item in baseline.missing_checklist_items {
        if !target.missing_checklist_items.contains(&item) {
            target.missing_checklist_items.push(item);
        }
    }
    if target.suggested_justification.trim().is_empty() {
        target.suggested_justification = baseline.suggested_justification;
    }
    if target.readiness_score == 0 {
        target.readiness_score = baseline.readiness_score;
    }
    if target.risk_level.trim().is_empty() {
        target.risk_level = baseline.risk_level;
    }
}

/// Loads bounded IPD performed events (MAR, lab, procedures, consumables) and billed lines.
async fn load_admission_events_and_bills(
    state: &AppState,
    claims: &Claims,
    admission_id: Uuid,
) -> Result<(Vec<ClinicalChargeEvent>, Vec<String>), AppError> {
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(claims)).await?;
    let patient_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT patient_id FROM admissions WHERE id = $1 AND tenant_id = $2",
    )
    .bind(admission_id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError::NotFound)?;
    require_patient_viewer(state, claims, patient_id).await?;

    let mut events = Vec::new();
    let mar_rows = sqlx::query_as::<_, (String, i64)>(
        "SELECT drug_name, COUNT(*)::bigint FROM ipd_medication_administration \
         WHERE admission_id = $1 AND tenant_id = $2 AND status = 'given' \
         GROUP BY drug_name ORDER BY drug_name LIMIT 40",
    )
    .bind(admission_id)
    .bind(claims.tenant_id)
    .fetch_all(&mut *tx)
    .await?;
    for (drug, qty) in mar_rows {
        events.push(ClinicalChargeEvent {
            category: "MAR Medication".to_owned(),
            description: drug,
            quantity: qty,
            performed_at: None,
        });
    }

    let order_rows = sqlx::query_as::<_, (String, String, i64)>(
        "SELECT 'Lab'::text, t.name, 1::bigint FROM lab_orders lo \
         JOIN lab_test_catalog t ON t.id = lo.test_id AND t.tenant_id = lo.tenant_id \
         WHERE lo.patient_id = $1 AND lo.tenant_id = $2 AND lo.status = 'verified' \
           AND lo.deleted_at IS NULL \
         UNION ALL \
         SELECT 'Procedure/OT'::text, pc.name, 1::bigint FROM procedure_orders po \
         JOIN procedure_catalog pc ON pc.id = po.procedure_id AND pc.tenant_id = po.tenant_id \
         WHERE po.patient_id = $1 AND po.tenant_id = $2 AND po.status = 'completed' \
           AND po.deleted_at IS NULL \
         UNION ALL \
         SELECT 'Consumable'::text, sc.name, GREATEST(pci.quantity - pci.returned_qty, 1)::bigint \
         FROM patient_consumable_issues pci \
         JOIN store_catalog sc ON sc.id = pci.catalog_item_id AND sc.tenant_id = pci.tenant_id \
         WHERE pci.patient_id = $1 AND pci.tenant_id = $2 AND pci.is_chargeable \
           AND pci.deleted_at IS NULL AND pci.quantity > pci.returned_qty \
         LIMIT 60",
    )
    .bind(patient_id)
    .bind(claims.tenant_id)
    .fetch_all(&mut *tx)
    .await?;
    for (category, description, quantity) in order_rows {
        events.push(ClinicalChargeEvent {
            category,
            description,
            quantity,
            performed_at: None,
        });
    }

    let billed = sqlx::query_scalar::<_, String>(
        "SELECT ii.description FROM invoice_items ii \
         JOIN invoices i ON i.id = ii.invoice_id AND i.tenant_id = ii.tenant_id \
         WHERE ii.tenant_id = $1 AND (i.admission_id = $2 OR i.patient_id = $3) \
           AND i.deleted_at IS NULL AND ii.deleted_at IS NULL AND i.status <> 'cancelled' \
         ORDER BY ii.created_at DESC LIMIT 200",
    )
    .bind(claims.tenant_id)
    .bind(admission_id)
    .bind(patient_id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((events, billed))
}

/// `POST /api/ai/ipd-leakage-audit` (`MB-259`) — flags unbilled OT/ICU/MAR/consumable/lab events.
async fn ipd_leakage_audit(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(req): Json<IpdLeakageAuditRequest>,
) -> Result<Json<IpdLeakageAuditReport>, AppError> {
    let _ = permit(&claims, permissions::ai::assistant::USE)?;
    let _ = permit(&claims, permissions::billing::invoices::VIEW)?;
    let _cfg = require_enabled_cfg(&state, &claims.tenant_id).await?;

    let (mut events, mut billed) =
        load_admission_events_and_bills(&state, &claims, req.admission_id).await?;
    events.extend(req.performed_events);
    billed.extend(req.billed_items);

    let report = audit_ipd_leakage_heuristic(req.admission_id, &events, &billed);
    Ok(Json(report))
}

/// `POST /api/ai/radiology-draft` (`MB-260`) — structured Findings + Impression with hard PC-PNDT guard.
async fn radiology_draft(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(req): Json<RadiologyDraftRequest>,
) -> Result<Json<RadiologyDraftResponse>, AppError> {
    let _ = permit(&claims, permissions::ai::assistant::USE)?;
    let _ = permit(&claims, permissions::radiology::reports::CREATE)?;
    let cfg = require_enabled_cfg(&state, &claims.tenant_id).await?;
    if let Some(pid) = req.patient_id {
        require_patient_viewer(&state, &claims, pid).await?;
    }

    let obs_usg = is_obstetric_ultrasound(&req);
    let sanitized_req = sanitize_radiology_request(&req, obs_usg);
    let raw = format!(
        "Modality: {}\nBody part: {}\nIndication: {}\nBullets:\n{}",
        sanitized_req.modality,
        sanitized_req.body_part,
        sanitized_req.clinical_indication.as_deref().unwrap_or("-"),
        sanitized_req.findings_bullets.join("\n- ")
    );
    let mut session = redaction::session_for(&state, &claims, req.patient_id, None).await?;
    let redacted = session.redact(&raw).map_err(|e| llm::unsafe_to_send(&e))?;
    let pre = Redacted::fixed(RADIOLOGY_PREAMBLE);

    let mut draft = match try_llm_extract::<RadiologyDraftResponse>(&cfg, &pre, &redacted).await {
        Some(mut d) => {
            d.findings = session.rehydrate(&d.findings);
            d.impression = session.rehydrate(&d.impression);
            d.recommendations = session.rehydrate(&d.recommendations);
            d.used_fallback = false;
            d
        }
        None => build_radiology_draft_heuristic(&sanitized_req),
    };

    enforce_pcpndt_guardrail(&mut draft, obs_usg);
    if obs_usg {
        let (_, input_redacted) = scrub_pcpndt_text(&req.findings_bullets.join(" "));
        for term in input_redacted {
            if !draft.pcpndt_redacted_terms.contains(&term) {
                draft.pcpndt_redacted_terms.push(term);
            }
        }
    }
    Ok(Json(draft))
}

/// Strips any fetal-sex terms from input bullets before prompting when obstetric USG applies.
fn sanitize_radiology_request(req: &RadiologyDraftRequest, obs_usg: bool) -> RadiologyDraftRequest {
    if !obs_usg {
        return req.clone();
    }
    let mut clean = req.clone();
    clean.findings_bullets = req
        .findings_bullets
        .iter()
        .map(|b| scrub_pcpndt_text(b).0)
        .collect();
    clean.clinical_indication = req
        .clinical_indication
        .as_deref()
        .map(|s| scrub_pcpndt_text(s).0);
    clean
}
