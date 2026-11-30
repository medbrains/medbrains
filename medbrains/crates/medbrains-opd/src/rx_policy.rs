//! Antimicrobial stewardship and the formulary, at the moment of prescribing.
//!
//! A WHO AWaRe Reserve antibiotic needs an antimicrobial stewardship request
//! (NABH AMS, ICMR AMSP): the prescriber states the indication, the request is
//! raised here as `pending`, and the pharmacy dispenses once the stewardship
//! team approves it — the pharmacy's dispense gate holds that line. A
//! non-formulary medicine needs the prescriber's justification, filed to audit;
//! the pharmacy then needs formulary approval to dispense it.
//!
//! Which lines are Reserve or non-formulary is the pharmacy catalogue's answer.
//! The server installs that lookup with [`install_policy_lookup`], so this
//! crate does not build the pharmacy brick
//! (docs/decisions/2026-11-30-opd-without-pharmacy.md).

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use axum::extract::{Path, State};
use axum::{Extension, Json};
use chrono::NaiveDate;
use medbrains_core::permissions;
use medbrains_health_services::patient as gate;
use medbrains_kernel as kernel;
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;
use serde::Serialize;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::PrescriptionItemInput;

/// The prescribing rule a line falls under.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PolicyRule {
    /// WHO `AWaRe` Reserve antibiotic without an approved stewardship request.
    ReserveAntibiotic,
    /// Not on the hospital formulary.
    NonFormulary,
}

/// One line the pharmacy catalogue says the prescriber must answer for.
#[derive(Debug, Clone)]
pub struct PolicyFinding {
    pub rule: PolicyRule,
    /// The line as written on the prescription.
    pub drug_name: String,
    /// Active ingredient, so the stewardship request matches whatever the brand.
    pub ingredient: Option<String>,
    /// A pending stewardship request already covers this Reserve line.
    pub has_live_request: bool,
}

/// The catalogue lookup: Reserve and non-formulary findings for `items`, read
/// in the prescription's transaction (tenant, patient, items).
pub type PolicyLookup = for<'a, 't> fn(
    &'a mut Transaction<'t, Postgres>,
    Uuid,
    Uuid,
    &'a [PrescriptionItemInput],
) -> Pin<
    Box<dyn Future<Output = Result<Vec<PolicyFinding>, AppError>> + Send + 'a>,
>;

/// The server's lookup; unset in a binary built without the pharmacy brick.
static POLICY_LOOKUP: OnceLock<PolicyLookup> = OnceLock::new();

/// Installs the catalogue lookup once, when the router is built; a second
/// call keeps the first.
pub fn install_policy_lookup(lookup: PolicyLookup) {
    // ponytail: first install wins; there is one pharmacy catalogue.
    let _ = POLICY_LOOKUP.set(lookup);
}

/// Findings from the installed lookup. With none installed there is no
/// pharmacy catalogue to mark a medicine Reserve or non-formulary, and nothing
/// is dispensed in-house, so there is nothing to answer for.
async fn policy_findings(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    policy: &RxPolicy<'_>,
) -> Result<Vec<PolicyFinding>, AppError> {
    let Some(lookup) = POLICY_LOOKUP.get() else {
        tracing::warn!("no pharmacy catalogue lookup installed; prescribing policy skipped");
        return Ok(Vec::new());
    };
    lookup(tx, claims.tenant_id, policy.patient_id, policy.items).await
}

/// One prescription being written or edited, and the prescriber's answers.
/// Shared by OPD prescribing and the CPOE order basket.
#[derive(Debug)]
pub struct RxPolicy<'a> {
    pub patient_id: Uuid,
    pub doctor_id: Uuid,
    pub prescription_id: Uuid,
    pub items: &'a [PrescriptionItemInput],
    pub stewardship_indication: Option<&'a str>,
    pub non_formulary_reason: Option<&'a str>,
}

fn given(text: Option<&str>) -> Option<&str> {
    text.map(str::trim).filter(|t| !t.is_empty())
}

/// The flagged medicines' names, comma-separated, for the refusal message.
fn drug_list(findings: &[&PolicyFinding]) -> String {
    findings
        .iter()
        .map(|f| f.drug_name.as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

/// Reserve lines with no live (pending or approved) request for this patient.
fn unrequested_reserve(findings: &[PolicyFinding]) -> Vec<&PolicyFinding> {
    findings
        .iter()
        .filter(|f| f.rule == PolicyRule::ReserveAntibiotic && !f.has_live_request)
        .collect()
}

/// Refuse a Reserve antibiotic without an indication and a non-formulary
/// medicine without a reason; with them, raise the stewardship request and file
/// the justification. Runs inside the prescription's transaction, so a refusal
/// leaves nothing behind.
pub async fn enforce_rx_policy(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    policy: &RxPolicy<'_>,
) -> Result<(), AppError> {
    let findings = policy_findings(tx, claims, policy).await?;
    let reserve = unrequested_reserve(&findings);
    let non_formulary: Vec<&PolicyFinding> = findings
        .iter()
        .filter(|f| f.rule == PolicyRule::NonFormulary)
        .collect();

    let indication = given(policy.stewardship_indication);
    if !reserve.is_empty() && indication.is_none() {
        return Err(AppError::Conflict(format!(
            "{} is an AWaRe Reserve antibiotic. State the indication (organism, culture sent, \
             why an Access or Watch agent will not do) to raise an antimicrobial stewardship \
             request; the pharmacy dispenses it once the request is approved.",
            drug_list(&reserve)
        )));
    }
    let justification = given(policy.non_formulary_reason);
    if !non_formulary.is_empty() && justification.is_none() {
        return Err(AppError::Conflict(format!(
            "{} is not on the hospital formulary. Give the clinical reason for prescribing it; \
             the pharmacy needs formulary approval before dispensing.",
            drug_list(&non_formulary)
        )));
    }

    if let Some(indication) = indication.filter(|_| !reserve.is_empty()) {
        let mut request_ids = Vec::with_capacity(reserve.len());
        for finding in &reserve {
            request_ids
                .push(raise_stewardship_request(tx, claims, policy, finding, indication).await?);
        }
        audit(
            tx,
            claims,
            policy.prescription_id,
            "prescription.stewardship_requested",
            &serde_json::json!({
                "prescription_id": policy.prescription_id,
                "indication": indication,
                "antibiotics": drug_list(&reserve),
                "stewardship_request_ids": request_ids,
            }),
        )
        .await?;
    }
    if let Some(reason) = justification.filter(|_| !non_formulary.is_empty()) {
        audit(
            tx,
            claims,
            policy.prescription_id,
            "prescription.non_formulary_justified",
            &serde_json::json!({
                "prescription_id": policy.prescription_id,
                "reason": reason,
                "medicines": drug_list(&non_formulary),
            }),
        )
        .await?;
    }
    Ok(())
}

/// A pending request in the stewardship team's queue, named by the active
/// ingredient so the pharmacy's check finds it whatever the brand.
async fn raise_stewardship_request(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    policy: &RxPolicy<'_>,
    finding: &PolicyFinding,
    indication: &str,
) -> Result<Uuid, AppError> {
    let line = policy
        .items
        .iter()
        .find(|i| i.drug_name == finding.drug_name);
    let antibiotic = finding
        .ingredient
        .as_deref()
        .unwrap_or(finding.drug_name.as_str());
    let id = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO antibiotic_stewardship_requests \
           (tenant_id, patient_id, antibiotic_name, dose, route, frequency, indication, \
            requested_by) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id",
    )
    .bind(claims.tenant_id)
    .bind(policy.patient_id)
    .bind(antibiotic)
    .bind(line.map(|l| l.dosage.as_str()))
    .bind(line.and_then(|l| l.route.as_deref()))
    .bind(line.map(|l| l.frequency.as_str()))
    .bind(indication)
    .bind(policy.doctor_id)
    .fetch_one(&mut **tx)
    .await?;
    Ok(id)
}

async fn audit(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    prescription_id: Uuid,
    action: &str,
    values: &serde_json::Value,
) -> Result<(), AppError> {
    kernel::audit::append(
        tx,
        &kernel::audit::AuditEntry {
            tenant_id: claims.tenant_id,
            user_id: Some(claims.sub),
            action,
            entity_type: "prescription",
            entity_id: Some(prescription_id),
            old_values: None,
            new_values: Some(values),
            ip_address: None,
        },
    )
    .await?;
    Ok(())
}

/// A stewardship request that still counts: pending or approved, not expired.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct LiveStewardshipRequest {
    pub id: Uuid,
    pub antibiotic_name: String,
    pub request_status: String,
    pub auto_stop_date: Option<NaiveDate>,
}

/// `GET /api/opd/patients/{id}/stewardship-requests` — the patient's live
/// antimicrobial stewardship requests, so the prescription writer asks for an
/// indication only when the server will.
pub async fn list_live_stewardship_requests(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(patient_id): Path<Uuid>,
) -> Result<Json<Vec<LiveStewardshipRequest>>, AppError> {
    let permit = kernel::authz::permit_any(
        &claims,
        &[
            permissions::opd::visit::UPDATE,
            permissions::nurse::prescriptions::DRAFT,
        ],
    )?;
    gate::require_patient_access(&state, &claims, patient_id).await?;

    let mut tx = kernel::tenant_tx(&state.db, &permit).await?;
    let rows = sqlx::query_as::<_, LiveStewardshipRequest>(
        "SELECT id, antibiotic_name, request_status::text AS request_status, auto_stop_date \
           FROM antibiotic_stewardship_requests \
          WHERE tenant_id = $1 AND patient_id = $2 AND deleted_at IS NULL \
            AND request_status IN ('approved', 'pending') \
            AND (auto_stop_date IS NULL OR auto_stop_date >= CURRENT_DATE) \
          ORDER BY requested_at DESC \
          LIMIT 50",
    )
    .bind(claims.tenant_id)
    .bind(patient_id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}
