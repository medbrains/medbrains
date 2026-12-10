//! Hospital AI master status (`GET /api/ai/status`) and multilingual
//! Hindi/Indic structured draft extraction (`POST /api/ai/intake-draft`) for
//! Patient Registration and Vitals. Strictly draft-only: never writes to the
//! database, always redacts identifiers before calling the model, and refuses
//! whenever the hospital's AI master switch is off.

use std::time::Duration;

use axum::{Extension, Json, extract::State};
use medbrains_core::ai_redact::{KnownIdentifiers, PseudonymMap, Redacted, Redactor};
use medbrains_core::permissions;
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::middleware::authorization::{
    require_any_permission, require_permission,
};
use medbrains_server_core::state::AppState;
use medbrains_server_services::llm;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

const MAX_INTAKE_CHARS: usize = 2_000;
const INTAKE_TIMEOUT: Duration = Duration::from_secs(30);

const REG_PREAMBLE: &str = "You extract structured patient registration fields from free text \
typed or dictated in English, Hindi (Devanagari or Hinglish), Tamil, Telugu, Kannada, Malayalam, \
Marathi, Bengali, Gujarati, or Punjabi. Put the English/Latin transliteration in first_name and \
last_name, and keep the original native-script full name (if non-Latin) in full_name_local. \
Normalize gender strictly to male, female, or other (empty if not stated). Extract age_years as \
an integer (0..130) only if stated. Keep placeholders like [PHONE_1] unchanged. Never invent \
missing values; leave unmentioned fields empty or null.";

const VITALS_PREAMBLE: &str = "You extract clinical vital signs from free text typed or dictated \
in English, Hindi, Hinglish, Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati, or \
Punjabi. Return numeric readings only for vitals explicitly mentioned: bp_systolic (mmHg), \
bp_diastolic (mmHg), pulse (bpm), temperature_c (Celsius — convert Fahrenheit to Celsius if given \
in F, e.g. 101 F -> 38.3), spo2 (%), respiratory_rate (/min), weight_kg (kg), height_cm (cm), and \
any short clinical context in notes. Never invent values; leave unmentioned fields null.";

/// Response from `GET /api/ai/status` — whether the hospital's AI switch is on.
#[derive(Debug, Serialize)]
pub(crate) struct AiStatusResponse {
    pub enabled: bool,
}

/// Which clinical intake form the draft is being extracted for.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum IntakeKind {
    Registration,
    Vitals,
}

/// Request body for `POST /api/ai/intake-draft`.
#[derive(Debug, Deserialize)]
pub(crate) struct IntakeDraftRequest {
    pub kind: IntakeKind,
    pub text: String,
}

/// Extracted draft fields for Patient Registration.
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema, PartialEq, Eq)]
pub(crate) struct RegistrationDraft {
    #[serde(default)]
    pub first_name: String,
    #[serde(default)]
    pub last_name: String,
    #[serde(default)]
    pub full_name_local: String,
    #[serde(default)]
    pub gender: String,
    #[serde(default)]
    pub age_years: Option<u16>,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub blood_group: String,
    #[serde(default)]
    pub address_city: String,
    #[serde(default)]
    pub chief_complaint: String,
}

/// Extracted draft fields for Vitals recording.
#[derive(Debug, Default, Deserialize, Serialize, JsonSchema, PartialEq)]
pub(crate) struct VitalsDraft {
    #[serde(default)]
    pub bp_systolic: Option<i32>,
    #[serde(default)]
    pub bp_diastolic: Option<i32>,
    #[serde(default)]
    pub pulse: Option<i32>,
    #[serde(default)]
    pub temperature_c: Option<f64>,
    #[serde(default)]
    pub spo2: Option<i32>,
    #[serde(default)]
    pub respiratory_rate: Option<i32>,
    #[serde(default)]
    pub weight_kg: Option<f64>,
    #[serde(default)]
    pub height_cm: Option<f64>,
    #[serde(default)]
    pub notes: String,
}

/// Response from `POST /api/ai/intake-draft`.
#[derive(Debug, Serialize)]
pub(crate) struct IntakeDraftResponse {
    pub kind: &'static str,
    pub draft: serde_json::Value,
}

/// Routes for hospital AI status and multilingual intake drafting.
pub(crate) fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/ai/status", axum::routing::get(ai_status))
        .route("/api/ai/intake-draft", axum::routing::post(intake_draft))
}

/// `GET /api/ai/status` — reports whether AI is enabled for this hospital.
///
/// Callable by any authenticated user so the UI can hide all AI controls
/// cleanly when the hospital administrator switches AI off.
async fn ai_status(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<AiStatusResponse>, AppError> {
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let stored = sqlx::query_scalar::<_, serde_json::Value>(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = 'ai' AND key = 'config' AND deleted_at IS NULL",
    )
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;
    let cfg = stored.unwrap_or_default();
    let (provider, _) = llm::effective_provider(&cfg);
    let enabled = llm::ai_switched_on(&cfg) && provider != "off";
    Ok(Json(AiStatusResponse { enabled }))
}

/// `POST /api/ai/intake-draft` — parse Hindi/Indic/English text into a
/// structured Registration or Vitals draft for human review.
async fn intake_draft(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<IntakeDraftRequest>,
) -> Result<Json<IntakeDraftResponse>, AppError> {
    require_permission(&claims, permissions::ai::assistant::USE)?;
    match body.kind {
        IntakeKind::Registration => require_permission(&claims, permissions::patients::CREATE)?,
        IntakeKind::Vitals => require_any_permission(
            &claims,
            &[
                permissions::opd::vitals::CREATE,
                permissions::nurse::vitals::RECORD,
            ],
        )?,
    }
    let text = body.text.trim();
    if text.is_empty() || text.chars().count() > MAX_INTAKE_CHARS {
        return Err(AppError::BadRequest(format!(
            "Enter between 1 and {MAX_INTAKE_CHARS} characters."
        )));
    }
    let cfg = llm::resolve_config(&state, &claims.tenant_id).await?;
    if !cfg.enabled {
        return Err(AppError::ForbiddenReason(
            "AI is switched off for this hospital.".to_owned(),
        ));
    }
    let today =
        medbrains_server_core::hospital_time::tenant_local_today(&state.db, claims.tenant_id)
            .await?;
    let mut redactor = Redactor::new(PseudonymMap::default(), &KnownIdentifiers::default(), today);
    let redacted = redactor.redact(text).map_err(|e| llm::unsafe_to_send(&e))?;

    let (kind, draft) = match body.kind {
        IntakeKind::Registration => {
            let pre = Redacted::fixed(REG_PREAMBLE);
            let raw = run_extract::<RegistrationDraft>(&cfg, &pre, &redacted).await?;
            let clean = clean_registration(raw, |s| redactor.rehydrate(s));
            let val = serde_json::to_value(clean).map_err(|e| AppError::Internal(e.to_string()))?;
            ("registration", val)
        }
        IntakeKind::Vitals => {
            let pre = Redacted::fixed(VITALS_PREAMBLE);
            let raw = run_extract::<VitalsDraft>(&cfg, &pre, &redacted).await?;
            let clean = clean_vitals(raw, |s| redactor.rehydrate(s));
            let val = serde_json::to_value(clean).map_err(|e| AppError::Internal(e.to_string()))?;
            ("vitals", val)
        }
    };
    Ok(Json(IntakeDraftResponse { kind, draft }))
}

/// Runs a bounded structured extraction call via the shared `rig` LLM gateway.
async fn run_extract<T>(
    cfg: &llm::AiConfig,
    preamble: &Redacted,
    prompt: &Redacted,
) -> Result<T, AppError>
where
    T: JsonSchema + serde::de::DeserializeOwned + Serialize + Send + Sync + 'static,
{
    tokio::time::timeout(
        INTAKE_TIMEOUT,
        llm::extract_with::<T>(cfg, preamble, prompt),
    )
    .await
    .map_err(|_| AppError::ServiceUnavailable("AI draft timed out; try again.".to_owned()))?
}

/// Rehydrates and normalizes extracted registration fields within safe bounds.
fn clean_registration(
    mut d: RegistrationDraft,
    rehydrate: impl Fn(&str) -> String,
) -> RegistrationDraft {
    d.first_name = rehydrate(d.first_name.trim());
    d.last_name = rehydrate(d.last_name.trim());
    d.full_name_local = rehydrate(d.full_name_local.trim());
    d.phone = rehydrate(d.phone.trim())
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();
    d.address_city = rehydrate(d.address_city.trim());
    d.chief_complaint = rehydrate(d.chief_complaint.trim());
    d.gender = match d.gender.trim().to_ascii_lowercase().as_str() {
        "male" | "m" => "male".to_owned(),
        "female" | "f" => "female".to_owned(),
        "other" => "other".to_owned(),
        _ => String::new(),
    };
    d.age_years = d.age_years.filter(|&a| a <= 130);
    d
}

/// Rehydrates and clamps extracted vitals readings to physiological ranges.
fn clean_vitals(mut v: VitalsDraft, rehydrate: impl Fn(&str) -> String) -> VitalsDraft {
    v.bp_systolic = v.bp_systolic.filter(|&x| (40..=300).contains(&x));
    v.bp_diastolic = v.bp_diastolic.filter(|&x| (20..=200).contains(&x));
    v.pulse = v.pulse.filter(|&x| (20..=250).contains(&x));
    v.temperature_c = v.temperature_c.and_then(|t| {
        let c = if t > 45.0 && t <= 115.0 {
            ((t - 32.0) * 5.0 / 9.0 * 10.0).round() / 10.0
        } else {
            (t * 10.0).round() / 10.0
        };
        (30.0..=45.0).contains(&c).then_some(c)
    });
    v.spo2 = v.spo2.filter(|&x| (50..=100).contains(&x));
    v.respiratory_rate = v.respiratory_rate.filter(|&x| (4..=60).contains(&x));
    v.weight_kg = v.weight_kg.filter(|&w| (0.3..=400.0).contains(&w));
    v.height_cm = v.height_cm.filter(|&h| (20.0..=260.0).contains(&h));
    v.notes = rehydrate(v.notes.trim());
    v
}

#[cfg(test)]
mod tests {
    use super::{RegistrationDraft, VitalsDraft, clean_registration, clean_vitals};

    #[test]
    fn clean_registration_normalizes_gender_phone_and_age() {
        let raw = RegistrationDraft {
            first_name: " Ramesh ".to_owned(),
            last_name: " Kumar ".to_owned(),
            full_name_local: "रमेश कुमार".to_owned(),
            gender: "M".to_owned(),
            age_years: Some(45),
            phone: "+91 98765-43210".to_owned(),
            ..Default::default()
        };
        let out = clean_registration(raw, str::to_owned);
        assert_eq!(out.first_name, "Ramesh");
        assert_eq!(out.full_name_local, "रमेश कुमार");
        assert_eq!(out.gender, "male");
        assert_eq!(out.phone, "+919876543210");
        assert_eq!(out.age_years, Some(45));
    }

    #[test]
    fn clean_vitals_converts_fahrenheit_and_drops_out_of_range() {
        let raw = VitalsDraft {
            bp_systolic: Some(130),
            bp_diastolic: Some(80),
            temperature_c: Some(101.3),
            spo2: Some(98),
            pulse: Some(999),
            ..Default::default()
        };
        let out = clean_vitals(raw, str::to_owned);
        assert_eq!(out.bp_systolic, Some(130));
        assert_eq!(out.temperature_c, Some(38.5));
        assert_eq!(out.spo2, Some(98));
        assert_eq!(out.pulse, None);
    }
}
