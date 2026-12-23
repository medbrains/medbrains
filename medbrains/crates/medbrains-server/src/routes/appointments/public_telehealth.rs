//! Public telehealth booking helper — creates a `tele_consultations` record
//! and enqueues a video-room creation outbox event (defaulting to Google Meet)
//! inside the same transaction as `public_book_appointment`.

use medbrains_core::appointment::Appointment;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use super::{PublicBookingRequest, PublicBookingResponse};
use crate::error::AppError;

/// Supported video providers for public `EasyBook` / `DocTalk` telehealth bookings.
const ALLOWED_PUBLIC_PROVIDERS: &[&str] = &["google_meet", "teams", "zoom", "jitsi"];

/// Resolves and validates the requested telehealth provider, defaulting to `google_meet`.
fn resolve_public_provider(raw: Option<&str>) -> Result<&'static str, AppError> {
    let cleaned = raw.map(str::trim).filter(|s| !s.is_empty());
    match cleaned {
        None | Some("google_meet") => Ok("google_meet"),
        Some("teams") => Ok("teams"),
        Some("zoom") => Ok("zoom"),
        Some("jitsi") => Ok("jitsi"),
        Some(other) => Err(AppError::BadRequest(format!(
            "Unsupported telehealth provider '{other}'; expected one of {ALLOWED_PUBLIC_PROVIDERS:?}"
        ))),
    }
}

/// Maps an API video provider to its outbox event type, if asynchronous creation is needed.
fn outbox_event_for_provider(provider: &str) -> Option<&'static str> {
    match provider {
        "google_meet" => Some("meeting.google_meet.create"),
        "teams" => Some("meeting.teams.create"),
        "zoom" => Some("meeting.zoom.create"),
        _ => None,
    }
}

/// Schedules telehealth if requested, commits the booking transaction, and
/// builds the `PublicBookingResponse` payload.
pub(super) async fn finalize_public_booking(
    mut tx: Transaction<'_, Postgres>,
    tenant_id: Uuid,
    appointment: Appointment,
    body: &PublicBookingRequest,
    doctor_name: Option<String>,
    department_name: Option<String>,
    qr_code_data: String,
) -> Result<PublicBookingResponse, AppError> {
    let (consultation_id, video_provider) = maybe_schedule_public_telehealth(
        &mut tx,
        tenant_id,
        &appointment,
        body.is_telehealth,
        body.video_provider.as_deref(),
    )
    .await?;
    tx.commit().await?;
    let message = if consultation_id.is_some() {
        "Telehealth appointment booked. Your video consultation link is being prepared."
    } else {
        "Appointment booked. Show QR code at kiosk on arrival."
    };
    Ok(PublicBookingResponse {
        appointment_id: appointment.id,
        appointment_date: appointment.appointment_date,
        slot_start: appointment.slot_start,
        doctor_name: doctor_name.unwrap_or_else(|| "Doctor".to_owned()),
        department_name: department_name.unwrap_or_else(|| "Dept".to_owned()),
        qr_code_data,
        status: "confirmed".to_owned(),
        message: message.to_owned(),
        consultation_id,
        video_provider,
    })
}

/// Schedules a `tele_consultations` row and outbox job only when `is_telehealth` is true.
async fn maybe_schedule_public_telehealth(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    appointment: &Appointment,
    is_telehealth: bool,
    requested_provider: Option<&str>,
) -> Result<(Option<Uuid>, Option<String>), AppError> {
    if !is_telehealth {
        return Ok((None, None));
    }
    let (id, provider) =
        schedule_public_tele_consultation(tx, tenant_id, appointment, requested_provider).await?;
    Ok((Some(id), Some(provider.to_owned())))
}

/// Inserts a scheduled `tele_consultations` row for a newly booked public
/// telehealth appointment and queues the video room creation outbox job.
async fn schedule_public_tele_consultation(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    appointment: &Appointment,
    requested_provider: Option<&str>,
) -> Result<(Uuid, &'static str), AppError> {
    let provider = resolve_public_provider(requested_provider)?;
    let room_id = format!("doctalk-{}", Uuid::new_v4().simple());
    let scheduled_at = appointment
        .appointment_date
        .and_time(appointment.slot_start)
        .and_utc();

    let consult_id: Uuid = sqlx::query_scalar(
        // allow-raw-sql: inserts public telehealth consultation linked to newly booked appointment
        "INSERT INTO tele_consultations \
         (tenant_id, appointment_id, patient_id, doctor_id, room_id, provider, status, scheduled_at) \
         VALUES ($1, $2, $3, $4, $5, $6, 'scheduled', $7) \
         RETURNING id",
    )
    .bind(tenant_id)
    .bind(appointment.id)
    .bind(appointment.patient_id)
    .bind(appointment.doctor_id)
    .bind(&room_id)
    .bind(provider)
    .bind(scheduled_at)
    .fetch_one(&mut **tx)
    .await?;

    if let Some(event_type) = outbox_event_for_provider(provider) {
        medbrains_outbox::queue_in_tx(
            tx,
            medbrains_outbox::OutboxRow {
                tenant_id,
                aggregate_type: "tele_consultation",
                aggregate_id: Some(consult_id),
                event_type,
                payload: serde_json::json!({
                    "consultation_id": consult_id,
                    "topic": "DocTalk Tele-consultation",
                }),
                idempotency_key: Some(consult_id.to_string()),
            },
        )
        .await
        .map_err(|e| AppError::Internal(format!("telehealth outbox queue failed: {e}")))?;
    }

    Ok((consult_id, provider))
}

#[cfg(test)]
mod tests {
    use super::{outbox_event_for_provider, resolve_public_provider};

    #[test]
    fn defaults_to_google_meet_and_validates_known_providers() {
        assert_eq!(resolve_public_provider(None).ok(), Some("google_meet"));
        assert_eq!(
            resolve_public_provider(Some("  ")).ok(),
            Some("google_meet")
        );
        assert_eq!(resolve_public_provider(Some("teams")).ok(), Some("teams"));
        assert_eq!(resolve_public_provider(Some("zoom")).ok(), Some("zoom"));
        assert_eq!(resolve_public_provider(Some("jitsi")).ok(), Some("jitsi"));
        assert!(resolve_public_provider(Some("skype")).is_err());
    }

    #[test]
    fn maps_api_providers_to_outbox_events() {
        assert_eq!(
            outbox_event_for_provider("google_meet"),
            Some("meeting.google_meet.create")
        );
        assert_eq!(
            outbox_event_for_provider("teams"),
            Some("meeting.teams.create")
        );
        assert_eq!(
            outbox_event_for_provider("zoom"),
            Some("meeting.zoom.create")
        );
        assert_eq!(outbox_event_for_provider("jitsi"), None);
    }
}
