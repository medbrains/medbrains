//! B2C Patient App Health Hydration, Family Circles & White-Label Engine (`MB-266`, `MB-267`, `MB-268`).
//!
//! 1. Auto-hydrates daily medication reminder slots from signed OPD/IPD prescriptions (`MB-266`).
//! 2. Evaluates longitudinal biomarker trends (HbA1c, LDL, Creatinine, TSH) against reference ranges (`MB-266`).
//! 3. Enforces Family Caregiver Circle ReBAC scopes & IRDAI 3-hour discharge TPA SLA (`MB-267`).
//! 4. Validates runtime hospital white-label branding & vernacular lab summary disclosures (`MB-268`).

use serde::{Deserialize, Serialize};

/// One prescribed medicine row from a signed prescription.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignedRxMedicine {
    pub drug_name: String,
    /// Standard Indian dosing pattern such as `1-0-1`, `1-1-1`, `0-0-1`, `1-0-0`.
    pub frequency_pattern: String,
    pub food_timing: String,
    pub duration_days: u16,
}

/// Scheduled daily patient reminder hydrated automatically from a signed Rx.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HydratedMedSlot {
    pub drug_name: String,
    pub slot_label: String,
    pub local_time_hhmm: String,
    pub food_timing: String,
}

/// Auto-hydrates structured reminder slots from a signed prescription (`MB-266`).
#[must_use]
pub fn hydrate_medication_slots(rx_items: &[SignedRxMedicine]) -> Vec<HydratedMedSlot> {
    let mut slots = Vec::new();
    let schedule = [
        ("Morning", "08:00"),
        ("Afternoon", "13:00"),
        ("Night", "21:00"),
    ];
    for item in rx_items {
        let parts: Vec<&str> = item.frequency_pattern.trim().split('-').collect();
        for (idx, (label, time)) in schedule.iter().enumerate() {
            let active = parts
                .get(idx)
                .is_some_and(|v| v.trim() != "0" && !v.trim().is_empty());
            if active {
                slots.push(HydratedMedSlot {
                    drug_name: item.drug_name.clone(),
                    slot_label: (*label).to_string(),
                    local_time_hhmm: (*time).to_string(),
                    food_timing: item.food_timing.clone(),
                });
            }
        }
    }
    slots
}

/// Longitudinal biomarker trajectory direction for B2C health trend charts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BiomarkerTrend {
    Improving,
    Stable,
    Worsening,
    InsufficientData,
}

/// Evaluates trend direction across chronologically ordered lab readings (scaled x100).
#[must_use]
pub fn evaluate_biomarker_trend(
    readings_x100: &[i64],
    ref_low_x100: i64,
    ref_high_x100: i64,
) -> BiomarkerTrend {
    if readings_x100.len() < 2 {
        return BiomarkerTrend::InsufficientData;
    }
    let prev = readings_x100[readings_x100.len() - 2];
    let curr = readings_x100[readings_x100.len() - 1];
    let dist = |v: i64| -> i64 {
        if v < ref_low_x100 {
            ref_low_x100 - v
        } else if v > ref_high_x100 {
            v - ref_high_x100
        } else {
            0
        }
    };
    let prev_d = dist(prev);
    let curr_d = dist(curr);
    if curr_d < prev_d {
        BiomarkerTrend::Improving
    } else if curr_d > prev_d {
        BiomarkerTrend::Worsening
    } else {
        BiomarkerTrend::Stable
    }
}

/// Family caregiver ReBAC permission scope (`MB-267`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CaregiverScope {
    ViewLiveQueue,
    ViewLabReports,
    BookAppointments,
    PayBills,
}

/// Checks whether a caregiver relationship has active, non-revoked access to `scope`.
#[must_use]
pub fn caregiver_can_access(
    consent_active: bool,
    granted_scopes: &[CaregiverScope],
    requested: CaregiverScope,
) -> bool {
    consent_active && granted_scopes.contains(&requested)
}

/// Checks IRDAI 3-hour (180-minute) final cashless TPA discharge approval SLA (`MB-267`).
#[must_use]
pub fn irdai_tpa_discharge_sla_breached(elapsed_minutes: u32) -> bool {
    elapsed_minutes > 180
}

/// Runtime white-label hospital branding manifest for B2C patient app (`MB-268`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HospitalWhiteLabelTheme {
    pub hospital_code: String,
    pub display_name: String,
    pub primary_accent_token: String,
    pub default_language_iso: String,
    pub clinical_ai_disclaimer_required: bool,
}

/// Builds a safe hospital white-label theme manifest enforcing clinical AI disclaimer.
#[must_use]
pub fn build_white_label_theme(
    hospital_code: &str,
    display_name: &str,
    default_language_iso: &str,
) -> HospitalWhiteLabelTheme {
    let lang = match default_language_iso.trim().to_ascii_lowercase().as_str() {
        "en" | "hi" | "ta" | "te" | "kn" | "mr" | "gu" | "bn" | "ml" => {
            default_language_iso.trim().to_ascii_lowercase()
        }
        _ => "en".to_string(),
    };
    HospitalWhiteLabelTheme {
        hospital_code: hospital_code.trim().to_ascii_uppercase(),
        display_name: display_name.trim().to_string(),
        primary_accent_token: "--mb-brand-primary".to_string(),
        default_language_iso: lang,
        clinical_ai_disclaimer_required: true,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        BiomarkerTrend, CaregiverScope, SignedRxMedicine, build_white_label_theme,
        caregiver_can_access, evaluate_biomarker_trend, hydrate_medication_slots,
        irdai_tpa_discharge_sla_breached,
    };

    #[test]
    fn rx_hydration_creates_exact_morning_and_night_slots_for_1_0_1() {
        let slots = hydrate_medication_slots(&[SignedRxMedicine {
            drug_name: "Metformin 500mg".to_string(),
            frequency_pattern: "1-0-1".to_string(),
            food_timing: "After food".to_string(),
            duration_days: 30,
        }]);
        assert_eq!(slots.len(), 2);
        assert_eq!(slots[0].slot_label, "Morning");
        assert_eq!(slots[1].slot_label, "Night");
    }

    #[test]
    fn biomarker_trend_caregiver_rebac_irdai_sla_and_branding_work() {
        // HbA1c dropping from 8.4% -> 7.1% toward normal (4.0%..5.7%) is Improving
        assert_eq!(
            evaluate_biomarker_trend(&[840, 710], 400, 570),
            BiomarkerTrend::Improving
        );
        assert_eq!(
            evaluate_biomarker_trend(&[520, 690], 400, 570),
            BiomarkerTrend::Worsening
        );
        assert!(caregiver_can_access(
            true,
            &[CaregiverScope::ViewLabReports, CaregiverScope::PayBills],
            CaregiverScope::ViewLabReports
        ));
        assert!(!caregiver_can_access(
            false,
            &[CaregiverScope::ViewLabReports],
            CaregiverScope::ViewLabReports
        ));
        assert!(!irdai_tpa_discharge_sla_breached(180));
        assert!(irdai_tpa_discharge_sla_breached(181));

        let theme = build_white_label_theme("rishi", "Rishi Hospital", "hi");
        assert_eq!(theme.hospital_code, "RISHI");
        assert_eq!(theme.default_language_iso, "hi");
        assert!(theme.clinical_ai_disclaimer_required);
    }
}
