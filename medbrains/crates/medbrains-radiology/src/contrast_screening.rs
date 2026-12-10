//! Pre-contrast kidney risk & reaction screening (`MB-251`).
//!
//! Uses the hospital's shared `clinical / kidney_function_checks` settings
//! (`egfr_inpatient_days`, `egfr_outpatient_days`, `contrast_egfr_threshold`),
//! selects only verified eGFR values per 1.73 m² within the recency window,
//! and applies the configured contrast hold threshold (30 or 45 mL/min/1.73 m²).

use axum::{Extension, Json, extract::State};
use chrono::{Duration, Utc};
use medbrains_core::permissions;
use medbrains_kernel::{Actor, require_permission};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

/// Valid contrast hold thresholds (ACR-NKF 2020 = 30; ESUR/KDIGO = 45).
const VALID_THRESHOLDS: [i32; 2] = [30, 45];
const DEFAULT_INPATIENT_DAYS: i64 = 7;
const DEFAULT_OUTPATIENT_DAYS: i64 = 30;
const DEFAULT_CONTRAST_THRESHOLD: i32 = 30;
const MAX_WINDOW_DAYS: i64 = 365;

/// LOINC codes for estimated GFR per 1.73 m² (excludes creatinine clearance).
const EGFR_LOINC: &[&str] = &[
    "98979-8", "62238-1", "88293-6", "88294-4", "94677-2", "50210-4", "33914-3", "77147-7",
    "48642-3", "48643-1", "50044-7", "69405-9",
];

/// Request body for `POST /api/radiology/contrast-screening`.
#[derive(Debug, Deserialize)]
pub struct ContrastScreeningRequest {
    pub patient_id: Uuid,
    /// Attested prior reaction to iodinated contrast: none | mild | moderate | severe.
    pub prior_contrast_reaction: Option<String>,
    #[serde(default)]
    pub on_metformin: bool,
}

/// Response body for `POST /api/radiology/contrast-screening`.
#[derive(Debug, Serialize)]
pub struct ContrastScreeningResult {
    /// Latest qualifying eGFR (mL/min/1.73 m²) within the hospital's recency window.
    pub egfr: Option<f64>,
    pub cin_risk: &'static str,
    pub reaction_risk: &'static str,
    pub metformin_action: &'static str,
    /// Overall recommendation: proceed | proceed_with_caution | hold_review.
    pub clearance: &'static str,
    pub flags: Vec<String>,
}

/// Hospital kidney-function screening rules read from `tenant_settings`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContrastKidneyRules {
    pub inpatient_days: i64,
    pub outpatient_days: i64,
    pub contrast_threshold: i32,
}

impl Default for ContrastKidneyRules {
    /// Published ACR-NKF defaults (7d inpatient, 30d outpatient, threshold 30).
    fn default() -> Self {
        Self {
            inpatient_days: DEFAULT_INPATIENT_DAYS,
            outpatient_days: DEFAULT_OUTPATIENT_DAYS,
            contrast_threshold: DEFAULT_CONTRAST_THRESHOLD,
        }
    }
}

impl ContrastKidneyRules {
    /// Parses stored JSON settings, clamping invalid or looser values back to safe defaults.
    #[must_use]
    pub fn from_value(value: &Value) -> Self {
        let d = Self::default();
        let days = |key: &str, fallback: i64| {
            value
                .get(key)
                .and_then(Value::as_i64)
                .filter(|n| (1..=MAX_WINDOW_DAYS).contains(n))
                .unwrap_or(fallback)
        };
        let threshold = value
            .get("contrast_egfr_threshold")
            .and_then(Value::as_i64)
            .and_then(|n| i32::try_from(n).ok())
            .filter(|n| VALID_THRESHOLDS.contains(n))
            .unwrap_or(d.contrast_threshold);
        Self {
            inpatient_days: days("egfr_inpatient_days", d.inpatient_days),
            outpatient_days: days("egfr_outpatient_days", d.outpatient_days),
            contrast_threshold: threshold,
        }
    }

    /// Returns the eGFR recency window in days for inpatient vs outpatient status.
    #[must_use]
    pub const fn window_days(&self, inpatient: bool) -> i64 {
        if inpatient {
            self.inpatient_days
        } else {
            self.outpatient_days
        }
    }
}

/// Loads `clinical / kidney_function_checks` from `tenant_settings`.
async fn load_kidney_rules(
    tx: &mut medbrains_kernel::Tx,
    tenant_id: Uuid,
) -> Result<ContrastKidneyRules, AppError> {
    let value = sqlx::query_scalar::<_, Value>(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = 'clinical' \
           AND key = 'kidney_function_checks' AND deleted_at IS NULL",
    )
    .bind(tenant_id)
    .fetch_optional(&mut **tx)
    .await?;
    Ok(value
        .as_ref()
        .map(ContrastKidneyRules::from_value)
        .unwrap_or_default())
}

/// Checks whether the patient currently has an open inpatient admission.
async fn is_open_inpatient(
    tx: &mut medbrains_kernel::Tx,
    tenant_id: Uuid,
    patient_id: Uuid,
) -> Result<bool, AppError> {
    let open = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (SELECT 1 FROM admissions WHERE tenant_id = $1 AND patient_id = $2 \
           AND status IN ('admitted', 'transferred') AND discharged_at IS NULL \
           AND deleted_at IS NULL)",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .fetch_one(&mut **tx)
    .await?;
    Ok(open)
}

/// Queries the patient's latest verified eGFR (per 1.73 m²) within `window_days`.
async fn latest_qualifying_egfr(
    tx: &mut medbrains_kernel::Tx,
    tenant_id: Uuid,
    patient_id: Uuid,
    window_days: i64,
) -> Result<Option<f64>, AppError> {
    let cutoff = Utc::now() - Duration::days(window_days);
    let egfr = sqlx::query_scalar::<_, Option<f64>>(
        "SELECT lr.numeric_value::float8 FROM lab_results lr \
         JOIN lab_orders lo ON lo.id = lr.order_id AND lo.tenant_id = lr.tenant_id \
         LEFT JOIN lab_test_catalog ltc ON ltc.id = lo.test_id AND ltc.tenant_id = lo.tenant_id \
         WHERE lr.tenant_id = $1 AND lo.patient_id = $2 AND lr.numeric_value IS NOT NULL \
           AND lr.deleted_at IS NULL AND lo.status = 'verified'::lab_order_status \
           AND COALESCE(lo.collected_at, lo.verified_at, lr.created_at) >= $3 \
           AND (ltc.loinc_code = ANY($4) OR lower(lr.parameter_name) LIKE '%gfr%' \
                OR lower(lr.parameter_name) LIKE '%glomerular%') \
           AND lower(lr.parameter_name) NOT LIKE '%clearance%' AND lr.numeric_value > 0 \
           AND (lr.unit IS NULL OR lower(translate(lr.unit, E'² \\t', '2')) LIKE 'ml/min/1.73%') \
         ORDER BY COALESCE(lo.collected_at, lo.verified_at, lr.created_at) DESC LIMIT 1",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .bind(cutoff)
    .bind(EGFR_LOINC)
    .fetch_optional(&mut **tx)
    .await?
    .flatten();
    Ok(egfr)
}

/// Checks active patient allergy rows for iodinated contrast or iodine allergens.
async fn has_documented_contrast_allergy(
    tx: &mut medbrains_kernel::Tx,
    tenant_id: Uuid,
    patient_id: Uuid,
) -> Result<bool, AppError> {
    let found: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM patient_allergies \
         WHERE tenant_id = $1 AND patient_id = $2 AND is_active \
           AND (lower(allergen_name) LIKE '%contrast%' OR lower(allergen_name) LIKE '%iodine%' \
             OR lower(allergen_name) LIKE '%iodinated%' OR lower(allergen_name) LIKE '%iohexol%' \
             OR lower(allergen_name) LIKE '%iodixanol%' OR lower(allergen_name) LIKE '%ioversol%' \
             OR lower(allergen_name) LIKE '%iopamidol%'))",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .fetch_one(&mut **tx)
    .await?;
    Ok(found)
}

/// Classifies CIN risk from eGFR against the hospital's configured contrast hold threshold.
fn classify_cin_risk(
    egfr: Option<f64>,
    threshold: i32,
    window_days: i64,
    flags: &mut Vec<String>,
) -> &'static str {
    let hold_below = f64::from(threshold);
    match egfr {
        None => {
            flags.push(format!(
                "No verified eGFR within the last {window_days} days — check renal function before contrast."
            ));
            "unknown"
        }
        Some(e) if e < hold_below => {
            flags.push(format!(
                "eGFR {e:.0} (below hospital threshold {threshold}) — high CIN risk; radiologist review, \
                 consider non-contrast or alternative imaging and peri-procedure hydration."
            ));
            "high"
        }
        Some(e) if e < 45.0 => {
            flags.push(format!(
                "eGFR {e:.0} — moderate CIN risk; hydrate and minimise contrast volume."
            ));
            "moderate"
        }
        Some(e) if e < 60.0 => "low_moderate",
        Some(_) => "low",
    }
}

/// Computes pre-contrast CIN risk, allergy risk, metformin hold, and overall clearance.
#[must_use]
pub fn compute_contrast_screening(
    egfr: Option<f64>,
    contrast_threshold: i32,
    window_days: i64,
    prior_reaction: &str,
    on_metformin: bool,
    contrast_allergy_on_record: bool,
) -> ContrastScreeningResult {
    let mut flags = Vec::new();
    let cin_risk = classify_cin_risk(egfr, contrast_threshold, window_days, &mut flags);
    let reaction_risk =
        classify_reaction_risk(prior_reaction, contrast_allergy_on_record, &mut flags);
    let metformin_action = classify_metformin_action(egfr, on_metformin, &mut flags);

    let clearance = if cin_risk == "high" || reaction_risk == "severe" {
        "hold_review"
    } else if cin_risk == "moderate" || cin_risk == "unknown" || reaction_risk == "moderate" {
        "proceed_with_caution"
    } else {
        "proceed"
    };

    ContrastScreeningResult {
        egfr,
        cin_risk,
        reaction_risk,
        metformin_action,
        clearance,
        flags,
    }
}

/// Evaluates attested contrast reaction severity and chart-documented contrast allergies.
fn classify_reaction_risk(
    prior_reaction: &str,
    contrast_allergy_on_record: bool,
    flags: &mut Vec<String>,
) -> &'static str {
    let mut risk = match prior_reaction {
        "severe" => {
            flags.push(
                "Prior SEVERE contrast reaction — radiologist must clear; premedication protocol \
                 and resuscitation readiness required."
                    .to_owned(),
            );
            "severe"
        }
        "moderate" => {
            flags.push(
                "Prior moderate contrast reaction — premedication protocol advised.".to_owned(),
            );
            "moderate"
        }
        "mild" => {
            flags.push("Prior mild contrast reaction — observe post-injection.".to_owned());
            "mild"
        }
        _ => "none",
    };
    if contrast_allergy_on_record {
        flags.push(
            "Documented iodinated-contrast / iodine allergy on record — radiologist clearance and a \
             premedication protocol are required (or use a non-contrast alternative)."
                .to_owned(),
        );
        risk = "severe";
    }
    risk
}

/// Evaluates whether metformin must be held for 48 hours around contrast administration.
fn classify_metformin_action(
    egfr: Option<f64>,
    on_metformin: bool,
    flags: &mut Vec<String>,
) -> &'static str {
    if !on_metformin {
        return "not_applicable";
    }
    if egfr.is_none_or(|e| e < 45.0) {
        flags.push(
            "On metformin with impaired/unknown renal function — hold metformin at contrast and \
             for 48h, recheck renal function before restarting."
                .to_owned(),
        );
        "hold_48h"
    } else {
        "continue"
    }
}

/// `POST /api/radiology/contrast-screening` — pre-contrast CIN + reaction risk using shared eGFR rules.
pub async fn contrast_screening(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<ContrastScreeningRequest>,
) -> Result<Json<ContrastScreeningResult>, AppError> {
    require_permission(&claims, permissions::radiology::orders::VIEW)?;
    medbrains_authz_gate::require_patient_access(&state, &claims, body.patient_id).await?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "radiology",
    )
    .await?;
    let prior = body.prior_contrast_reaction.as_deref().unwrap_or("none");
    let mut tx = medbrains_kernel::begin(&state.db, Actor::from_claims(&claims)).await?;
    let rules = load_kidney_rules(&mut tx, claims.tenant_id).await?;
    let inpatient = is_open_inpatient(&mut tx, claims.tenant_id, body.patient_id).await?;
    let window_days = rules.window_days(inpatient);
    let egfr =
        latest_qualifying_egfr(&mut tx, claims.tenant_id, body.patient_id, window_days).await?;
    let contrast_allergy =
        has_documented_contrast_allergy(&mut tx, claims.tenant_id, body.patient_id).await?;
    tx.commit().await?;
    Ok(Json(compute_contrast_screening(
        egfr,
        rules.contrast_threshold,
        window_days,
        prior,
        body.on_metformin,
        contrast_allergy,
    )))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{ContrastKidneyRules, compute_contrast_screening};

    /// Normal renal function with no reaction history proceeds cleanly.
    #[test]
    fn good_renal_no_history_proceeds() {
        let r = compute_contrast_screening(Some(90.0), 30, 30, "none", false, false);
        assert_eq!(r.cin_risk, "low");
        assert_eq!(r.clearance, "proceed");
    }

    /// eGFR below default 30 holds for radiologist review.
    #[test]
    fn low_egfr_holds_for_review() {
        let r = compute_contrast_screening(Some(25.0), 30, 7, "none", false, false);
        assert_eq!(r.cin_risk, "high");
        assert_eq!(r.clearance, "hold_review");
    }

    /// Shared hospital threshold 45 holds eGFR 38 while threshold 30 proceeds with caution.
    #[test]
    fn hospital_threshold_45_holds_borderline_egfr() {
        let acr = compute_contrast_screening(Some(38.0), 30, 30, "none", false, false);
        assert_eq!(acr.cin_risk, "moderate");
        assert_eq!(acr.clearance, "proceed_with_caution");

        let esur = compute_contrast_screening(Some(38.0), 45, 30, "none", false, false);
        assert_eq!(esur.cin_risk, "high");
        assert_eq!(esur.clearance, "hold_review");
        assert!(esur.flags.iter().any(|f| f.contains("threshold 45")));
    }

    /// Severe reaction or documented contrast allergy holds even with good eGFR.
    #[test]
    fn severe_reaction_and_documented_allergy_hold() {
        let r1 = compute_contrast_screening(Some(90.0), 30, 30, "severe", false, false);
        assert_eq!(r1.clearance, "hold_review");

        let r2 = compute_contrast_screening(Some(90.0), 30, 30, "none", false, true);
        assert_eq!(r2.reaction_risk, "severe");
        assert_eq!(r2.clearance, "hold_review");
    }

    /// Metformin is held when eGFR is impaired or missing within the recency window.
    #[test]
    fn metformin_held_and_window_reported_when_missing() {
        let r1 = compute_contrast_screening(Some(40.0), 30, 7, "none", true, false);
        assert_eq!(r1.metformin_action, "hold_48h");

        let r2 = compute_contrast_screening(None, 30, 7, "none", false, false);
        assert_eq!(r2.cin_risk, "unknown");
        assert_eq!(r2.clearance, "proceed_with_caution");
        assert!(r2.flags.iter().any(|f| f.contains("last 7 days")));
    }

    /// Invalid or loose kidney settings fall back safely to clinical defaults.
    #[test]
    fn kidney_rules_reject_loose_values() {
        let custom = ContrastKidneyRules::from_value(&json!({
            "egfr_inpatient_days": 5,
            "egfr_outpatient_days": 60,
            "contrast_egfr_threshold": 45
        }));
        assert_eq!(custom.window_days(true), 5);
        assert_eq!(custom.window_days(false), 60);
        assert_eq!(custom.contrast_threshold, 45);

        let invalid = ContrastKidneyRules::from_value(&json!({
            "egfr_inpatient_days": 0,
            "egfr_outpatient_days": 500,
            "contrast_egfr_threshold": 15
        }));
        assert_eq!(invalid, ContrastKidneyRules::default());
    }
}
