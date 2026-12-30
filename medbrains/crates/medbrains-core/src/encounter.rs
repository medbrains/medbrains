use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "encounter_type", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum EncounterType {
    Opd,
    Ipd,
    Emergency,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "encounter_status", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum EncounterStatus {
    Open,
    InProgress,
    Completed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct Encounter {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub patient_id: Uuid,
    pub encounter_type: EncounterType,
    pub status: EncounterStatus,
    pub department_id: Option<Uuid>,
    pub doctor_id: Option<Uuid>,
    pub encounter_date: NaiveDate,
    pub notes: Option<String>,
    pub attributes: serde_json::Value,
    pub visit_type: Option<String>,
    /// Why the patient came, recorded at the front desk before they ever reach a
    /// doctor. The doctor's own `consultations.chief_complaint` is a separate,
    /// clinical record — this one is the reception/nurse note that travels with
    /// the patient through the queue. Column is plural, the API is singular
    /// everywhere else (camp registrations, consultations), so it is renamed here.
    #[sqlx(rename = "chief_complaints")]
    pub chief_complaint: Option<String>,
    /// The hospital's own OPD number for this visit, when it keeps one per
    /// visit (`opd_number` policy). Per patient it is on the patient instead.
    #[sqlx(default)]
    #[serde(default)]
    pub encounter_number: Option<String>,
    /// Facility where this visit occurred (`NULL` = "Facility not recorded").
    #[sqlx(default)]
    #[serde(default)]
    pub facility_id: Option<Uuid>,
    /// How `facility_id` was recorded (`recorded` or `backfill_single`).
    #[sqlx(default)]
    #[serde(default)]
    pub facility_source: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "queue_status", rename_all = "snake_case")]
#[serde(rename_all = "snake_case")]
pub enum QueueStatus {
    Waiting,
    Called,
    InConsultation,
    Completed,
    NoShow,
    /// Taken off the queue by somebody; never seen.
    Cancelled,
    /// Left open when its day ended; the rollover closed it, never seen.
    Expired,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct OpdQueue {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub encounter_id: Uuid,
    pub department_id: Uuid,
    pub doctor_id: Option<Uuid>,
    pub token_number: i32,
    pub status: QueueStatus,
    pub queue_date: NaiveDate,
    pub called_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Whose turn this row is: the doctor the visit was registered to
    /// (`primary`), a colleague who accepted a referral (`cross_consult`), or
    /// the referring doctor again after the opinion (`returned`).
    #[sqlx(default)]
    pub kind: String,
    /// The referral that put the patient in this queue, if one did.
    #[sqlx(default)]
    pub referral_id: Option<Uuid>,
}

impl OpdQueue {
    /// Whether this row is the visit's own: only it closes the visit and its
    /// bill. A row read without the column (`""`) is a primary one, as every
    /// row was before visits held more than one.
    #[must_use]
    pub fn is_primary(&self) -> bool {
        !matches!(self.kind.as_str(), "cross_consult" | "returned")
    }
}
