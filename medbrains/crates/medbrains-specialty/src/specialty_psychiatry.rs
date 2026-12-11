#![allow(clippy::too_many_lines)]

use axum::{
    Extension, Json,
    extract::{Path, Query, State},
};
use medbrains_core::permissions;
use medbrains_core::specialty::psychiatry::{
    PsychAssessment, PsychCounselingSession, PsychEctRegister, PsychMhrbNotification, PsychPatient,
    PsychSeclusionRestraint,
};
use serde::Deserialize;
use uuid::Uuid;

use medbrains_authz_gate::mental_health::MentalHealthViewer;
use medbrains_server_core::{
    error::AppError, middleware::auth::Claims, middleware::authorization::require_permission,
    state::AppState,
};

// ══════════════════════════════════════════════════════════
//  Request / Query types
// ══════════════════════════════════════════════════════════

#[derive(Debug, Deserialize)]
pub struct ListPsychPatientsQuery {
    pub patient_id: Option<Uuid>,
    pub admission_category: Option<String>,
    pub substance_abuse: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct CreatePsychPatientRequest {
    pub patient_id: Uuid,
    pub admission_category: String,
    pub substance_abuse_flag: Option<bool>,
    pub treating_psychiatrist_id: Option<Uuid>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdatePsychPatientRequest {
    pub admission_category: Option<String>,
    /// Lifting the restriction lets the patient's care team (not only the
    /// treating psychiatrist) see the record — MHCA s.23 allows sharing with
    /// those providing care.
    pub is_restricted: Option<bool>,
    pub substance_abuse_flag: Option<bool>,
    pub treating_psychiatrist_id: Option<Uuid>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateAssessmentRequest {
    pub assessment_type: String,
    pub mental_status_exam: Option<serde_json::Value>,
    pub ham_d_score: Option<i32>,
    pub bprs_score: Option<i32>,
    pub gaf_score: Option<i32>,
    pub risk_assessment: Option<serde_json::Value>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateEctRequest {
    pub session_number: i32,
    pub consent_obtained: Option<bool>,
    pub laterality: String,
    pub stimulus_dose: Option<f64>,
    pub seizure_duration_sec: Option<i32>,
    pub anesthetic: Option<String>,
    pub muscle_relaxant: Option<String>,
    pub anesthetist_id: Option<Uuid>,
    pub complications: Option<String>,
    pub notes: Option<String>,
    /// MHCA s.95(2): required for a minor.
    pub board_permission_ref: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateRestraintRequest {
    pub restraint_type: String,
    pub reason: String,
    /// s.97(3): method and nature of the restraint.
    pub method: String,
    /// s.97(1)(a)/(4): the only means to prevent imminent harm.
    #[serde(default)]
    pub last_resort_confirmed: bool,
    /// Deprecated and ignored: persisted `authorised_by` is always derived from
    /// the authenticated session (`claims.sub`) per MHCA 2017 s.97(1)(b) (#6029).
    /// Kept optional on the DTO for backward compatibility with legacy clients.
    pub authorised_by: Option<Uuid>,
    pub review_due_hours: Option<i32>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ReleaseRestraintRequest {
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateMhrbNotificationRequest {
    pub notification_type: String,
    pub reference_number: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateMhrbNotificationRequest {
    pub status: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateCounselingRequest {
    pub session_type: String,
    pub therapist_id: Uuid,
    pub modality: Option<String>,
    pub duration_minutes: Option<i32>,
    pub outcome_rating: Option<i32>,
    pub notes: Option<String>,
}

// ══════════════════════════════════════════════════════════
//  Handlers — Psych Patients
// ══════════════════════════════════════════════════════════

pub async fn list_psych_patients(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Query(params): Query<ListPsychPatientsQuery>,
) -> Result<Json<Vec<PsychPatient>>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::patients::LIST)?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    // Two filters, one query: the patients this caller may reach at all (care
    // team), and — for a restricted record — the mental-health rule. An
    // unanswerable visible set is a 503 from `patient_filter`, never an empty
    // list that reads as "no psychiatric patients".
    let permitted_patients =
        medbrains_authz_gate::patient_filter(&state, &claims, params.patient_id).await?;
    let viewer = MentalHealthViewer::of(&claims);
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let rows = sqlx::query_as::<_, PsychPatient>(
        "SELECT * FROM psych_patients \
         WHERE deleted_at IS NULL AND ($1::text IS NULL OR admission_category::text = $1) \
         AND ($2::bool IS NULL OR substance_abuse_flag = $2) \
         AND ($3::uuid[] IS NULL OR patient_id = ANY($3)) \
         AND (NOT is_restricted OR NOT public.mental_health_withheld(patient_id, $4, $5)) \
         ORDER BY created_at DESC LIMIT 200",
    )
    .bind(&params.admission_category)
    .bind(params.substance_abuse)
    .bind(permitted_patients.as_deref())
    .bind(viewer.user_id)
    .bind(viewer.can_all)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

pub async fn get_psych_patient(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
) -> Result<Json<PsychPatient>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::patients::LIST)?;
    medbrains_authz_gate::mental_health::require_psych_record_access(&state, &claims, id).await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychPatient>(
        "SELECT * FROM psych_patients WHERE id = $1 AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

pub async fn create_psych_patient(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<CreatePsychPatientRequest>,
) -> Result<Json<PsychPatient>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::patients::CREATE,
    )?;
    // No route-derived id here, so the check's subject is the id the caller
    // sent. Weaker than a route-derived check, but it stops a psychiatric
    // record being opened against a patient outside the caller's reach.
    medbrains_authz_gate::require_patient_access(&state, &claims, body.patient_id).await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychPatient>(
        "INSERT INTO psych_patients \
         (tenant_id, patient_id, admission_category, \
          substance_abuse_flag, treating_psychiatrist_id, notes) \
         VALUES ($1, $2, $3::psych_admission_category, COALESCE($4, false), $5, $6) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(body.patient_id)
    .bind(&body.admission_category)
    .bind(body.substance_abuse_flag)
    // A restricted record is visible to its treating psychiatrist. Left
    // unnamed, the clinician enrolling the patient would lose sight of the
    // record they had just created.
    .bind(body.treating_psychiatrist_id.unwrap_or(claims.sub))
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

pub async fn update_psych_patient(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdatePsychPatientRequest>,
) -> Result<Json<PsychPatient>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::patients::UPDATE,
    )?;
    medbrains_authz_gate::mental_health::require_psych_record_access(&state, &claims, id).await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychPatient>(
        "UPDATE psych_patients SET \
         admission_category = COALESCE($2::psych_admission_category, admission_category), \
         substance_abuse_flag = COALESCE($3, substance_abuse_flag), \
         treating_psychiatrist_id = COALESCE($4, treating_psychiatrist_id), \
         notes = COALESCE($5, notes), \
         is_restricted = COALESCE($6, is_restricted) \
         WHERE id = $1 AND deleted_at IS NULL RETURNING *",
    )
    .bind(id)
    .bind(&body.admission_category)
    .bind(body.substance_abuse_flag)
    .bind(body.treating_psychiatrist_id)
    .bind(&body.notes)
    .bind(body.is_restricted)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

// ── Assessments ──────────────────────────────────────────

pub async fn list_assessments(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
) -> Result<Json<Vec<PsychAssessment>>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::assessments::LIST,
    )?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let rows = sqlx::query_as::<_, PsychAssessment>(
        "SELECT * FROM psych_assessments WHERE psych_patient_id = $1 AND deleted_at IS NULL \
         ORDER BY assessed_at DESC LIMIT 5000",
    )
    .bind(psych_patient_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

pub async fn create_assessment(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
    Json(body): Json<CreateAssessmentRequest>,
) -> Result<Json<PsychAssessment>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::assessments::CREATE,
    )?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychAssessment>(
        "INSERT INTO psych_assessments \
         (tenant_id, psych_patient_id, assessment_type, mental_status_exam, \
          ham_d_score, bprs_score, gaf_score, risk_assessment, assessed_by, notes) \
         VALUES ($1, $2, $3, COALESCE($4, '{}'::jsonb), $5, $6, $7, \
                 COALESCE($8, '{}'::jsonb), $9, $10) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(psych_patient_id)
    .bind(&body.assessment_type)
    .bind(&body.mental_status_exam)
    .bind(body.ham_d_score)
    .bind(body.bprs_score)
    .bind(body.gaf_score)
    .bind(&body.risk_assessment)
    .bind(claims.sub)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

// ── ECT Register ─────────────────────────────────────────

pub async fn list_ect_sessions(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
) -> Result<Json<Vec<PsychEctRegister>>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::ect::LIST)?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let rows = sqlx::query_as::<_, PsychEctRegister>(
        "SELECT * FROM psych_ect_register WHERE psych_patient_id = $1 AND deleted_at IS NULL \
         ORDER BY session_number LIMIT 5000",
    )
    .bind(psych_patient_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

pub async fn create_ect_session(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
    Json(body): Json<CreateEctRequest>,
) -> Result<Json<PsychEctRegister>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::ect::CREATE)?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    // MHCA 2017: ECT legally requires informed consent. `consent_obtained` no longer silently
    // defaults to true, and when claimed it must be backed by a signed consent record on file.
    let consent_claimed = body.consent_obtained.unwrap_or(false);
    if consent_claimed {
        let has_signed = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS (SELECT 1 FROM psych_patients pp \
             JOIN procedure_consents pc ON pc.patient_id = pp.patient_id AND pc.tenant_id = pp.tenant_id \
             WHERE pp.id = $1 AND pp.tenant_id = $2 AND pc.status = 'signed')",
        )
        .bind(psych_patient_id)
        .bind(claims.tenant_id)
        .fetch_one(&mut *tx)
        .await?;
        if !has_signed {
            return Err(AppError::BadRequest(
                "Cannot record consent for ECT — no signed informed-consent record is on file for \
                 this patient. Capture consent first (Mental Healthcare Act 2017)."
                    .to_owned(),
            ));
        }
    }

    // s.94 / s.95: no ECT in emergency treatment; for a minor only with the
    // guardian's consent and the Board's prior permission.
    crate::psych_mhca::check_ect_allowed(
        &mut tx,
        claims.tenant_id,
        psych_patient_id,
        consent_claimed,
        body.board_permission_ref.as_deref(),
    )
    .await?;

    let row = sqlx::query_as::<_, PsychEctRegister>(
        "INSERT INTO psych_ect_register \
         (tenant_id, psych_patient_id, session_number, consent_obtained, \
          laterality, stimulus_dose, seizure_duration_sec, anesthetic, \
          muscle_relaxant, performed_by, anesthetist_id, complications, notes, \
          board_permission_ref) \
         VALUES ($1, $2, $3, $4, $5::ect_laterality, \
                 $6, $7, $8, $9, $10, $11, $12, $13, $14) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(psych_patient_id)
    .bind(body.session_number)
    .bind(consent_claimed)
    .bind(&body.laterality)
    .bind(body.stimulus_dose)
    .bind(body.seizure_duration_sec)
    .bind(&body.anesthetic)
    .bind(&body.muscle_relaxant)
    .bind(claims.sub)
    .bind(body.anesthetist_id)
    .bind(&body.complications)
    .bind(&body.notes)
    .bind(body.board_permission_ref.as_deref().map(str::trim))
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

// ── Seclusion & Restraint ────────────────────────────────

pub async fn list_restraints(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
) -> Result<Json<Vec<PsychSeclusionRestraint>>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::restraint::LIST)?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let rows = sqlx::query_as::<_, PsychSeclusionRestraint>(
        "SELECT * FROM psych_seclusion_restraint WHERE psych_patient_id = $1 AND deleted_at IS NULL \
         ORDER BY start_time DESC LIMIT 5000",
    )
    .bind(psych_patient_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

/// MHCA-2017 / NABH restraint safeguard: a restraint order must be time-limited and periodically
/// reviewed, so the review interval can't be open-ended. Behavioural restraint for adults is
/// reviewed at least every 4 hours; an interval outside 1..=4h is rejected so the mandatory review
/// can't be deferred indefinitely (an unbounded value is effectively unmonitored restraint).
const MAX_RESTRAINT_REVIEW_HOURS: i32 = 4;

fn validated_review_hours(requested: Option<i32>) -> Result<i32, AppError> {
    let hours = requested.unwrap_or(MAX_RESTRAINT_REVIEW_HOURS);
    if (1..=MAX_RESTRAINT_REVIEW_HOURS).contains(&hours) {
        Ok(hours)
    } else {
        Err(AppError::BadRequest(format!(
            "Restraint review interval must be between 1 and {MAX_RESTRAINT_REVIEW_HOURS} hours \
             (MHCA 2017 / NABH: restraint must be time-limited and periodically reviewed)."
        )))
    }
}

/// Orders a physical or chemical restraint under MHCA 2017 s.97.
///
/// Both `ordered_by` and `authorised_by` are always derived from the
/// authenticated session (`claims.sub`); any client-supplied `authorised_by`
/// field is ignored so one user cannot attribute a statutory restraint order
/// to another clinician (#6029).
pub async fn create_restraint(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
    Json(body): Json<CreateRestraintRequest>,
) -> Result<Json<PsychSeclusionRestraint>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::restraint::MANAGE,
    )?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let review_hours = validated_review_hours(body.review_due_hours)?;
    crate::psych_mhca::validate_restraint(
        &body.restraint_type,
        &body.method,
        body.last_resort_confirmed,
    )?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychSeclusionRestraint>(
        "INSERT INTO psych_seclusion_restraint \
         (tenant_id, psych_patient_id, restraint_type, reason, \
          start_time, review_due_at, ordered_by, notes, \
          method, last_resort_confirmed, authorised_by) \
         VALUES ($1, $2, $3::restraint_type, $4, now(), \
                 now() + ($5 || ' hours')::interval, $6, $7, $8, $9, $10) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(psych_patient_id)
    .bind(&body.restraint_type)
    .bind(&body.reason)
    .bind(review_hours.to_string())
    .bind(claims.sub)
    .bind(&body.notes)
    .bind(body.method.trim())
    .bind(body.last_resort_confirmed)
    .bind(claims.sub)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

pub async fn release_restraint(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    Json(body): Json<ReleaseRestraintRequest>,
) -> Result<Json<PsychSeclusionRestraint>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::restraint::MANAGE,
    )?;
    medbrains_authz_gate::mental_health::require_psych_child_access(
        &state,
        &claims,
        medbrains_authz_gate::mental_health::PsychChild::Restraint,
        id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychSeclusionRestraint>(
        "UPDATE psych_seclusion_restraint SET \
         end_time = now(), released_by = $2, reviewed_at = now(), \
         notes = COALESCE($3, notes) \
         WHERE id = $1 AND end_time IS NULL RETURNING *",
    )
    .bind(id)
    .bind(claims.sub)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

// ── MHRB Notifications ──────────────────────────────────

pub async fn list_mhrb_notifications(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
) -> Result<Json<Vec<PsychMhrbNotification>>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::mhrb::MANAGE)?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let rows = sqlx::query_as::<_, PsychMhrbNotification>(
        "SELECT * FROM psych_mhrb_notifications WHERE psych_patient_id = $1 AND deleted_at IS NULL \
         ORDER BY created_at DESC LIMIT 5000",
    )
    .bind(psych_patient_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

pub async fn create_mhrb_notification(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
    Json(body): Json<CreateMhrbNotificationRequest>,
) -> Result<Json<PsychMhrbNotification>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::mhrb::MANAGE)?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychMhrbNotification>(
        "INSERT INTO psych_mhrb_notifications \
         (tenant_id, psych_patient_id, notification_type, reference_number, notes) \
         VALUES ($1, $2, $3, $4, $5) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(psych_patient_id)
    .bind(&body.notification_type)
    .bind(&body.reference_number)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

pub async fn update_mhrb_notification(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateMhrbNotificationRequest>,
) -> Result<Json<PsychMhrbNotification>, AppError> {
    require_permission(&claims, permissions::specialty::psychiatry::mhrb::MANAGE)?;
    medbrains_authz_gate::mental_health::require_psych_child_access(
        &state,
        &claims,
        medbrains_authz_gate::mental_health::PsychChild::MhrbNotification,
        id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychMhrbNotification>(
        "UPDATE psych_mhrb_notifications SET \
         status = COALESCE($2, status), \
         sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END, \
         acknowledged_at = CASE WHEN $2 = 'acknowledged' THEN now() ELSE acknowledged_at END, \
         notes = COALESCE($3, notes) \
         WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(&body.status)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

// ── Counseling Sessions ──────────────────────────────────

pub async fn list_counseling_sessions(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
) -> Result<Json<Vec<PsychCounselingSession>>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::assessments::LIST,
    )?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let rows = sqlx::query_as::<_, PsychCounselingSession>(
        "SELECT * FROM psych_counseling_sessions WHERE psych_patient_id = $1 AND deleted_at IS NULL \
         ORDER BY session_date DESC LIMIT 5000",
    )
    .bind(psych_patient_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

pub async fn create_counseling_session(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(psych_patient_id): Path<Uuid>,
    Json(body): Json<CreateCounselingRequest>,
) -> Result<Json<PsychCounselingSession>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::psychiatry::assessments::CREATE,
    )?;
    medbrains_authz_gate::mental_health::require_psych_record_access(
        &state,
        &claims,
        psych_patient_id,
    )
    .await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "psychiatry",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let row = sqlx::query_as::<_, PsychCounselingSession>(
        "INSERT INTO psych_counseling_sessions \
         (tenant_id, psych_patient_id, session_type, therapist_id, \
          modality, duration_minutes, outcome_rating, notes) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(psych_patient_id)
    .bind(&body.session_type)
    .bind(body.therapist_id)
    .bind(&body.modality)
    .bind(body.duration_minutes)
    .bind(body.outcome_rating)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

#[cfg(test)]
mod tests {
    use super::validated_review_hours;

    #[test]
    fn defaults_to_four_hours() {
        assert_eq!(validated_review_hours(None).unwrap(), 4);
    }

    #[test]
    fn accepts_within_bounds() {
        assert_eq!(validated_review_hours(Some(1)).unwrap(), 1);
        assert_eq!(validated_review_hours(Some(4)).unwrap(), 4);
    }

    #[test]
    fn rejects_unbounded_and_nonpositive() {
        // An open-ended interval would leave the patient in effectively unmonitored restraint.
        assert!(validated_review_hours(Some(9999)).is_err());
        assert!(validated_review_hours(Some(5)).is_err());
        assert!(validated_review_hours(Some(0)).is_err());
        assert!(validated_review_hours(Some(-1)).is_err());
    }

    /// Legacy clients may still send `authorised_by` in JSON; the DTO accepts
    /// it without failing deserialization while the handler ignores it (#6029).
    #[test]
    fn deserializes_legacy_authorised_by_for_backward_compat() -> Result<(), serde_json::Error> {
        let req: super::CreateRestraintRequest = serde_json::from_str(
            r#"{"restraint_type":"physical","reason":"Imminent harm","method":"Soft wrist","last_resort_confirmed":true,"authorised_by":"00000000-0000-0000-0000-000000000001"}"#,
        )?;
        assert!(req.authorised_by.is_some());
        Ok(())
    }
}
