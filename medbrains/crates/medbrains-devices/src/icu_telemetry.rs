//! ICU/OT monitor & ventilator telemetry ingestion + Auto-NEWS2 & IQC Lockout (`MB-270`).
//!
//! Normalises IEEE 11073 SDC / HL7 v2 vital observations into Royal College of Physicians
//! NEWS2 clinical deterioration scores and blocks auto-release of analyzer measurements
//! whenever Westgard IQC lockout is active on the source device.

use serde::{Deserialize, Serialize};

/// Canonical telemetry snapshot ingested from an ICU monitor, ventilator, or infusion pump.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryVitalSnapshot {
    pub device_id: String,
    pub respiratory_rate: u16,
    pub spo2_percent: u16,
    pub on_supplemental_o2: bool,
    pub systolic_bp: u16,
    pub heart_rate: u16,
    pub temp_celsius_x10: i16,
    pub alert_consciousness: bool,
    pub iqc_locked: bool,
}

/// Clinical escalation tier derived from the NEWS2 aggregate score.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum News2Escalation {
    Routine,
    LowMedium,
    Medium,
    HighUrgent,
}

/// Evaluation result returned for an ingested ICU/OT telemetry frame.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TelemetryAssessment {
    pub news2_score: u8,
    pub single_param_red_flag: bool,
    pub escalation: News2Escalation,
    pub release_blocked_by_iqc: bool,
}

/// Scores respiratory rate per RCP NEWS2 table.
fn score_rr(rr: u16) -> u8 {
    match rr {
        0..=8 | 25.. => 3,
        9..=11 => 1,
        12..=20 => 0,
        21..=24 => 2,
    }
}

/// Scores SpO2 (Scale 1) per RCP NEWS2 table.
fn score_spo2(spo2: u16) -> u8 {
    match spo2 {
        0..=91 => 3,
        92..=93 => 2,
        94..=95 => 1,
        _ => 0,
    }
}

/// Scores systolic blood pressure per RCP NEWS2 table.
fn score_sbp(sbp: u16) -> u8 {
    match sbp {
        0..=90 | 220.. => 3,
        91..=100 => 2,
        101..=110 => 1,
        _ => 0,
    }
}

/// Scores heart rate per RCP NEWS2 table.
fn score_hr(hr: u16) -> u8 {
    match hr {
        0..=40 | 131.. => 3,
        41..=50 | 91..=110 => 1,
        51..=90 => 0,
        111..=130 => 2,
    }
}

/// Scores body temperature (tenths of °C, e.g. `368` = 36.8°C) per RCP NEWS2 table.
fn score_temp(temp_x10: i16) -> u8 {
    match temp_x10 {
        i16::MIN..=350 => 3,
        351..=360 | 381..=390 => 1,
        361..=380 => 0,
        391..=i16::MAX => 2,
    }
}

/// Computes NEWS2 score, escalation tier, and Westgard IQC lockout status for a telemetry frame.
#[must_use]
pub fn evaluate_icu_telemetry(snap: &TelemetryVitalSnapshot) -> TelemetryAssessment {
    let parts = [
        score_rr(snap.respiratory_rate),
        score_spo2(snap.spo2_percent),
        if snap.on_supplemental_o2 { 2 } else { 0 },
        score_sbp(snap.systolic_bp),
        score_hr(snap.heart_rate),
        score_temp(snap.temp_celsius_x10),
        if snap.alert_consciousness { 0 } else { 3 },
    ];
    let news2_score: u8 = parts.iter().copied().sum();
    let single_param_red_flag = parts.iter().any(|&p| p >= 3);
    let escalation = if news2_score >= 7 {
        News2Escalation::HighUrgent
    } else if news2_score >= 5 {
        News2Escalation::Medium
    } else if single_param_red_flag {
        News2Escalation::LowMedium
    } else {
        News2Escalation::Routine
    };
    TelemetryAssessment {
        news2_score,
        single_param_red_flag,
        escalation,
        release_blocked_by_iqc: snap.iqc_locked,
    }
}

#[cfg(test)]
mod tests {
    use super::{News2Escalation, TelemetryVitalSnapshot, evaluate_icu_telemetry};

    #[test]
    fn normal_vitals_score_zero_and_stay_routine() {
        let res = evaluate_icu_telemetry(&TelemetryVitalSnapshot {
            device_id: "PHILIPS-MX800-01".to_string(),
            respiratory_rate: 16,
            spo2_percent: 98,
            on_supplemental_o2: false,
            systolic_bp: 120,
            heart_rate: 76,
            temp_celsius_x10: 368,
            alert_consciousness: true,
            iqc_locked: false,
        });
        assert_eq!(res.news2_score, 0);
        assert_eq!(res.escalation, News2Escalation::Routine);
        assert!(!res.release_blocked_by_iqc);
    }

    #[test]
    fn sepsis_deterioration_triggers_high_urgent_and_honours_iqc_lockout() {
        let res = evaluate_icu_telemetry(&TelemetryVitalSnapshot {
            device_id: "DRAGER-EVITA-02".to_string(),
            respiratory_rate: 28,
            spo2_percent: 89,
            on_supplemental_o2: true,
            systolic_bp: 84,
            heart_rate: 136,
            temp_celsius_x10: 394,
            alert_consciousness: false,
            iqc_locked: true,
        });
        assert!(res.news2_score >= 15);
        assert!(res.single_param_red_flag);
        assert_eq!(res.escalation, News2Escalation::HighUrgent);
        assert!(res.release_blocked_by_iqc);
    }
}
