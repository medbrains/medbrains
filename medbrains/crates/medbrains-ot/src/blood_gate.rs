//! The theatre "blood arranged" gate.
//!
//! Blood is arranged when the blood bank has a compatible crossmatch for this
//! patient that will still be valid when the operation starts (NABH
//! transfusion safety; D&C Part XII-B; the 72-hour sample rule the bank's own
//! issue gate applies).
//!
//! It reads `crossmatch_requests` and `blood_components`, the tables the
//! blood bank writes. The gate it replaces read `blood_requests`, which no
//! code writes, so it refused every real patient (#5962).

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use medbrains_server_core::{error::AppError, middleware::auth::Claims};

use crate::{CreateBookingRequest, UpdateBookingRequest, clash, consent};

/// Visible note written when rescheduling invalidates a prior blood-arranged flag.
pub const CLEARED_ON_RESCHEDULE: &str = "Blood arranged cleared on reschedule: no compatible \
     crossmatch covers the new scheduled start (72-hour validity). Send a fresh sample to the \
     blood bank.";

/// Resolved `(scheduled_date, blood_arranged, notes)` for a booking update, or a blocked refusal.
pub(crate) enum BookingUpdatePlan {
    /// Proceed with the resolved schedule date, blood flag, and notes values.
    Apply(Option<NaiveDate>, Option<bool>, Option<String>),
    /// Blocked; the refusal audit row is in `tx` so the caller commits and returns 400.
    Blocked(&'static str),
}

/// The refusal the theatre screen shows when no crossmatch covers the case.
pub const NO_CROSSMATCH: &str = "Cannot mark blood arranged: the blood bank has no \
     compatible crossmatch for this patient that is still valid at the scheduled start. A \
     crossmatch holds for 72 hours. Send a fresh sample to the blood bank for crossmatch first.";

/// Why blood cannot be marked arranged for this booking, or `None` when it can.
///
/// Passes only on a crossmatch the bank marked `compatible` (or `issued`, as
/// the bank's own issue gate accepts), tested no more than 72 hours before
/// the later of now and the scheduled start, and, when the bank tied a unit
/// to it, that unit still usable, in date at the start, and not issued to
/// another patient. `scheduled_start` is the start the same request is moving the case
/// to, if any. A request still `requested` or `testing` is not blood arranged.
pub async fn blood_arranged_gap(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    booking_id: Uuid,
    scheduled_start: Option<DateTime<Utc>>,
) -> Result<Option<&'static str>, AppError> {
    let covered = sqlx::query_scalar!(
        r#"SELECT EXISTS (
             SELECT 1 FROM crossmatch_requests xm
             LEFT JOIN blood_components bc
               ON bc.id = xm.component_id AND bc.tenant_id = xm.tenant_id
              WHERE xm.tenant_id = b.tenant_id AND xm.patient_id = b.patient_id
                AND xm.status IN ('compatible', 'issued') AND xm.deleted_at IS NULL
                AND xm.tested_at >= GREATEST(now(), COALESCE($3, b.scheduled_start))
                                    - interval '72 hours'
                AND (xm.component_id IS NULL OR (
                     bc.deleted_at IS NULL
                     AND bc.status IN ('available', 'reserved', 'crossmatched', 'issued')
                     AND bc.expiry_at > GREATEST(now(), COALESCE($3, b.scheduled_start))
                     AND (bc.issued_to_patient IS NULL OR bc.issued_to_patient = b.patient_id)))
           ) AS "covered!"
           FROM ot_bookings b
          WHERE b.id = $1 AND b.tenant_id = $2"#,
        booking_id,
        tenant_id,
        scheduled_start,
    )
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok((!covered).then_some(NO_CROSSMATCH))
}

/// Resolve `scheduled_date` against `scheduled_start`'s hospital-local date.
pub fn resolve_update_scheduled_date(
    requested_date: Option<NaiveDate>,
    start_local_date: Option<NaiveDate>,
) -> Result<Option<NaiveDate>, String> {
    match (requested_date, start_local_date) {
        (Some(_), None) => Err(
            "Cannot change scheduled_date without scheduled_start: send the \
             new scheduled_start so date and start time stay in sync."
                .to_owned(),
        ),
        (Some(given), Some(derived)) if given != derived => Err(format!(
            "scheduled_date ({given}) does not match scheduled_start ({derived} in hospital timezone)."
        )),
        (_, derived) => Ok(derived),
    }
}

/// Append the reschedule blood-cleared notice to existing notes without duplicating it.
#[must_use]
pub fn append_cleared_note(existing: Option<&str>) -> String {
    match existing.map(str::trim).filter(|s| !s.is_empty()) {
        Some(note) if note.contains(CLEARED_ON_RESCHEDULE) => note.to_owned(),
        Some(note) => format!("{note}\n{CLEARED_ON_RESCHEDULE}"),
        None => CLEARED_ON_RESCHEDULE.to_owned(),
    }
}

/// Refuse a new booking whose `scheduled_date` diverges from `scheduled_start`.
pub(crate) async fn check_create_date(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    body: &CreateBookingRequest,
) -> Result<(), AppError> {
    sync_schedule_date(
        tx,
        tenant_id,
        Some(body.scheduled_date),
        Some(body.scheduled_start),
    )
    .await?;
    Ok(())
}

/// Keep `scheduled_date` synchronized with `scheduled_start` in the tenant's timezone.
async fn sync_schedule_date(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    requested_date: Option<NaiveDate>,
    scheduled_start: Option<DateTime<Utc>>,
) -> Result<Option<NaiveDate>, AppError> {
    let derived = match scheduled_start {
        Some(instant) => Some(
            sqlx::query_scalar::<_, NaiveDate>(
                "SELECT (timezone(COALESCE((SELECT timezone FROM tenants WHERE id = $1), 'UTC'), $2))::date",
            )
            .bind(tenant_id)
            .bind(instant)
            .fetch_one(&mut **tx)
            .await?,
        ),
        None => None,
    };
    resolve_update_scheduled_date(requested_date, derived).map_err(AppError::BadRequest)
}

/// Validate schedule sync, clashes, and blood arrangement for a booking update.
pub(crate) async fn prepare_booking_update(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    id: Uuid,
    body: &UpdateBookingRequest,
) -> Result<BookingUpdatePlan, AppError> {
    let date = sync_schedule_date(
        tx,
        claims.tenant_id,
        body.scheduled_date,
        body.scheduled_start,
    )
    .await?;
    if body.ot_room_id.is_some()
        || body.anesthetist_id.is_some()
        || body.scheduled_start.is_some()
        || body.scheduled_end.is_some()
    {
        clash::refuse_moved_clash(tx, claims.tenant_id, id, body).await?;
    }
    enforce_booking_blood(tx, claims, id, body, date).await
}

/// Enforce the blood-arranged gate on booking updates, clearing stale flags on reschedule.
async fn enforce_booking_blood(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    id: Uuid,
    body: &UpdateBookingRequest,
    date: Option<NaiveDate>,
) -> Result<BookingUpdatePlan, AppError> {
    if body.blood_arranged == Some(true)
        && let Some(reason) =
            blood_arranged_gap(tx, claims.tenant_id, id, body.scheduled_start).await?
    {
        let values = serde_json::json!({ "reason": reason });
        consent::audit(tx, claims, "ot.blood_arranged.blocked", id, &values).await?;
        return Ok(BookingUpdatePlan::Blocked(reason));
    }
    let (mut blood, mut notes) = (body.blood_arranged, body.notes.clone());
    if let (None, Some(new_start)) = (body.blood_arranged, body.scheduled_start) {
        let (arranged, cur_notes): (bool, Option<String>) = sqlx::query_as(
            "SELECT blood_arranged, notes FROM ot_bookings WHERE id = $1 AND tenant_id = $2",
        )
        .bind(id)
        .bind(claims.tenant_id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(AppError::NotFound)?;
        if arranged
            && let Some(gap) = blood_arranged_gap(tx, claims.tenant_id, id, Some(new_start)).await?
        {
            let v = serde_json::json!({ "reason": CLEARED_ON_RESCHEDULE, "gap": gap, "scheduled_start": new_start });
            consent::audit(tx, claims, "ot.blood_arranged.cleared", id, &v).await?;
            blood = Some(false);
            notes = Some(append_cleared_note(
                body.notes.as_deref().or(cur_notes.as_deref()),
            ));
        }
    }
    Ok(BookingUpdatePlan::Apply(date, blood, notes))
}

#[cfg(test)]
mod tests {
    use super::{CLEARED_ON_RESCHEDULE, append_cleared_note, resolve_update_scheduled_date};
    use chrono::NaiveDate;

    /// Proves date/start cannot diverge and cleared notes are visible and idempotent.
    #[test]
    fn schedule_sync_and_cleared_note() {
        let d1 = NaiveDate::from_ymd_opt(2026, 12, 20);
        let d2 = NaiveDate::from_ymd_opt(2026, 12, 24);
        assert!(resolve_update_scheduled_date(d2, None).is_err());
        assert!(resolve_update_scheduled_date(d2, d1).is_err());
        assert_eq!(resolve_update_scheduled_date(None, d2).ok(), Some(d2));
        assert_eq!(resolve_update_scheduled_date(d2, d2).ok(), Some(d2));
        let merged = append_cleared_note(Some("Bring 2 units"));
        assert!(merged.ends_with(CLEARED_ON_RESCHEDULE));
        assert_eq!(append_cleared_note(Some(&merged)), merged);
    }
}
