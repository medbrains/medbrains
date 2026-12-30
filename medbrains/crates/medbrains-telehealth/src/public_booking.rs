//! Public telehealth booking helper — creates a `tele_consultations` record
//! and enqueues a video-room creation outbox event (defaulting to Google Meet)
//! inside the same transaction as `public_book_appointment`.

use chrono::{NaiveDate, NaiveTime};
use medbrains_core::appointment::Appointment;
use medbrains_server_core::error::AppError;
use serde::Serialize;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// Response returned after booking an appointment from the public booking page.
#[derive(Debug, Serialize)]
pub struct PublicBookingResponse {
    pub appointment_id: Uuid,
    pub appointment_date: NaiveDate,
    pub slot_start: NaiveTime,
    pub doctor_name: String,
    pub department_name: String,
    pub qr_code_data: String,
    pub status: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub consultation_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video_provider: Option<String>,
}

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
pub async fn finalize_public_booking(
    mut tx: Transaction<'_, Postgres>,
    tenant_id: Uuid,
    appointment: Appointment,
    telehealth: (bool, Option<&str>),
    names: (Option<String>, Option<String>),
    qr_code_data: String,
) -> Result<PublicBookingResponse, AppError> {
    let (is_telehealth, requested_provider) = telehealth;
    let (doctor_name, department_name) = names;
    let (consultation_id, video_provider, message) = maybe_schedule_public_telehealth(
        &mut tx,
        tenant_id,
        &appointment,
        is_telehealth,
        requested_provider,
    )
    .await?;
    tx.commit().await?;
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

/// Schedules a `tele_consultations` row and outbox job when `is_telehealth` is true,
/// returning `(consultation_id, video_provider, patient_message)`.
pub async fn maybe_schedule_public_telehealth(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    appointment: &Appointment,
    is_telehealth: bool,
    requested_provider: Option<&str>,
) -> Result<(Option<Uuid>, Option<String>, &'static str), AppError> {
    if !is_telehealth {
        return Ok((
            None,
            None,
            "Appointment booked. Show QR code at kiosk on arrival.",
        ));
    }
    let (id, provider) =
        schedule_public_tele_consultation(tx, tenant_id, appointment, requested_provider).await?;
    Ok((
        Some(id),
        Some(provider.to_owned()),
        "Telehealth appointment booked. Your video consultation link is being prepared.",
    ))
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
