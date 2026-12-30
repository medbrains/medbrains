//! Clinical safety invariants for IPD MAR, IV infusions, bed occupancy, and death summaries.

use medbrains_core::ipd::{AdmissionStatus, IpdMedicationAdministration, MarStatus};
use medbrains_server_core::clinical_credential::enforce_prescriber_credential;
use medbrains_server_core::error::AppError;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

type Tx<'a> = Transaction<'a, Postgres>;
type Res<T = ()> = Result<T, AppError>;

/// Construct a `400 BadRequest` error from a clinical-guard message.
fn bad(msg: impl Into<String>) -> AppError {
    AppError::BadRequest(msg.into())
}

/// Construct a `409 Conflict` error from a clinical-guard message.
fn conflict(msg: impl Into<String>) -> AppError {
    AppError::Conflict(msg.into())
}

/// Reject MAR or IV-infusion mutations when an admission is no longer `'admitted'`.
pub(crate) fn ensure_admission_is_active(status: AdmissionStatus) -> Res {
    if status != AdmissionStatus::Admitted {
        return Err(conflict(format!(
            "Admission is {status:?}; must be admitted."
        )));
    }
    Ok(())
}

/// Lock the admission `FOR SHARE` and confirm its status is `'admitted'` (`409 Conflict` else).
pub(crate) async fn require_active_adm(tx: &mut Tx<'_>, tid: Uuid, aid: Uuid) -> Res {
    let status = sqlx::query_scalar!(
        r#"SELECT status AS "status: AdmissionStatus" FROM admissions WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR SHARE"#,
        aid, tid,
    ).fetch_optional(&mut **tx).await?.ok_or(AppError::NotFound)?;
    ensure_admission_is_active(status)
}

/// Resolve a MAR row's admission (when not in the path) and lock it `FOR SHARE` as `'admitted'`.
pub(crate) async fn require_mar_adm(
    tx: &mut Tx<'_>,
    tid: Uuid,
    mar: Uuid,
    aid: Option<Uuid>,
) -> Res {
    let id = match aid {
        Some(id) => id,
        None => sqlx::query_scalar!(
            "SELECT admission_id FROM ipd_medication_administration WHERE id = $1 AND tenant_id = $2",
            mar, tid,
        ).fetch_optional(&mut **tx).await?.ok_or(AppError::NotFound)?,
    };
    require_active_adm(tx, tid, id).await
}

/// Whether an optional text field is absent or whitespace-only.
pub(crate) fn is_blank(s: &Option<String>) -> bool {
    s.as_deref().unwrap_or("").trim().is_empty()
}

/// Enforce MAR immutability and reject self-administration of high-alert medications.
pub(crate) fn check_mar_update(m: &IpdMedicationAdministration, s: MarStatus) -> Res {
    if matches!(m.status, MarStatus::Given | MarStatus::SelfAdministered) {
        return Err(conflict("Dose already administered and immutable."));
    }
    if matches!(s, MarStatus::SelfAdministered) && m.is_high_alert {
        return Err(bad("High-alert medications cannot be self-administered."));
    }
    Ok(())
}

/// Cancel pending scheduled MAR doses and discontinue active IV infusions on patient discharge.
pub(crate) async fn cancel_on_discharge(tx: &mut Tx<'_>, tid: Uuid, aid: Uuid, actor: Uuid) -> Res {
    sqlx::query!(
        "UPDATE ipd_medication_administration SET status = 'held'::mar_status, hold_reason = COALESCE(hold_reason, 'Cancelled on patient discharge'), deleted_at = NOW(), deleted_by = $3, delete_reason = 'Cancelled on patient discharge', updated_at = NOW() WHERE admission_id = $1 AND tenant_id = $2 AND status = 'scheduled'::mar_status AND deleted_at IS NULL",
        aid, tid, actor,
    ).execute(&mut **tx).await?;
    sqlx::query!(
        "UPDATE iv_fluid_orders SET status = 'discontinued', actual_end_time = COALESCE(actual_end_time, NOW()), discontinued_reason = COALESCE(discontinued_reason, 'Discontinued on patient discharge'), discontinued_by = COALESCE(discontinued_by, $3), discontinued_at = COALESCE(discontinued_at, NOW()), updated_at = NOW() WHERE admission_id = $1 AND tenant_id = $2 AND status IN ('ordered', 'running', 'paused') AND deleted_at IS NULL",
        aid, tid, actor,
    ).execute(&mut **tx).await?;
    Ok(())
}

/// Reject manual occupied targets (`400`) and edits to currently occupied beds (`409`).
pub(crate) fn validate_bed_change(target: &str, state: Option<(&str, Option<Uuid>)>) -> Res {
    if matches!(target, "occupied" | "occupied_transfer_pending") {
        return Err(bad("Beds become occupied only via admission or transfer."));
    }
    if let Some((cur, aid)) = state
        && (matches!(cur, "occupied" | "occupied_transfer_pending") || aid.is_some())
    {
        return Err(conflict("Bed is occupied; discharge or transfer first."));
    }
    Ok(())
}

/// Validate target status, lock `bed_states FOR UPDATE`, and reject occupied beds.
pub(crate) async fn lock_unoccupied_bed(
    tx: &mut Tx<'_>,
    tid: Uuid,
    bed: Uuid,
    target: &str,
) -> Res {
    validate_bed_change(target, None)?;
    let row = sqlx::query!(
        r#"SELECT status::text AS "status!", admission_id FROM bed_states WHERE location_id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE"#,
        bed, tid,
    ).fetch_optional(&mut **tx).await?.ok_or(AppError::NotFound)?;
    validate_bed_change(target, Some((&row.status, row.admission_id)))
}

/// Verify deceased discharge disposition and reject duplicate active death summaries.
pub(crate) fn validate_death_summary_preconditions(
    discharge_type: Option<&str>,
    exists: bool,
) -> Res {
    if discharge_type != Some("deceased") {
        return Err(conflict("Admission must be discharged as deceased first."));
    }
    if exists {
        return Err(conflict("Death summary already exists for this admission."));
    }
    Ok(())
}

/// Enforce clinician registration credentials for regulated IPD sign-off acts.
pub(crate) async fn check_cred(tx: &mut Tx<'_>, tid: Uuid, user: Uuid, action: &str) -> Res {
    enforce_prescriber_credential(tx, tid, user, None, action).await
}

/// Enforce credentials, lock `admissions FOR UPDATE`, and verify death-summary preconditions.
pub(crate) async fn prep_death(
    tx: &mut Tx<'_>,
    tid: Uuid,
    aid: Uuid,
    u: (Uuid, Option<Uuid>),
) -> Res<Uuid> {
    check_cred(tx, tid, u.0, "certify death summary").await?;
    if let Some(doc) = u.1.filter(|id| *id != u.0) {
        check_cred(tx, tid, doc, "certify death summary").await?;
    }
    let adm = sqlx::query!(
        r#"SELECT a.patient_id, a.discharge_type::text AS "discharge_type", EXISTS(SELECT 1 FROM ipd_death_summaries d WHERE d.admission_id = a.id AND d.tenant_id = a.tenant_id AND d.deleted_at IS NULL) AS "has_summary!" FROM admissions a WHERE a.id = $1 AND a.tenant_id = $2 AND a.deleted_at IS NULL FOR UPDATE"#,
        aid, tid,
    ).fetch_optional(&mut **tx).await?.ok_or(AppError::NotFound)?;
    validate_death_summary_preconditions(adm.discharge_type.as_deref(), adm.has_summary)?;
    Ok(adm.patient_id)
}
