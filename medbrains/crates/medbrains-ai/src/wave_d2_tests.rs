#![cfg(test)]

use chrono::NaiveDate;

use crate::coding_helper::{CodeSystem, suggest_codes};
use crate::forecasting::{forecast_bed_occupancy, forecast_opd_wait_mins, forecast_stockout};
use crate::lab_explainer::{
    AbnormalFlag, CRITICAL_ESCALATION, MANDATORY_DISCLAIMER, explain_lab_result,
};

/// Builds a test `NaiveDate`.
fn d(y: i32, m: u32, day: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, day).unwrap_or(NaiveDate::MIN)
}

#[test]
fn coding_helper_returns_unconfirmed_icd10_snomed_and_loinc() {
    let all = suggest_codes("dengue", None, 10);
    let has = |sys, code| all.iter().any(|c| c.system == sys && c.code == code);
    assert!(has(CodeSystem::Icd10, "A90"));
    assert!(has(CodeSystem::SnomedCt, "38362002"));
    assert!(has(CodeSystem::Loinc, "75377-2"));
    assert!(
        all.iter()
            .all(|c| !c.clinician_confirmed && c.confidence_pct >= 55)
    );

    let loinc = suggest_codes("hba1c", Some(CodeSystem::Loinc), 5);
    assert_eq!(loinc.len(), 1);
    assert_eq!((loinc[0].code, loinc[0].confidence_pct), ("4548-4", 95));
    assert!(suggest_codes("   ", None, 5).is_empty());
    assert!(suggest_codes("dengue", None, 0).is_empty());
}

#[test]
fn forecasting_covers_opd_bed_surge_and_pharmacy_stockout() {
    let opd = forecast_opd_wait_mins(&[20.0, f64::NAN, -5.0, 30.0, 42.0, 55.0]);
    assert!(opd.predicted_wait_mins >= 55 && opd.congestion_alert);
    assert!(!forecast_opd_wait_mins(&[]).congestion_alert);

    let beds = forecast_bed_occupancy(&[70, 78, 86, 92], 100);
    assert!(beds.occupancy_pct >= 85 && beds.surge_warning && beds.predicted_occupied <= 100);
    assert_eq!(forecast_bed_occupancy(&[10], 0).occupancy_pct, 0);

    let s = forecast_stockout(30, &[5.0, 10.0, 15.0], d(2026, 5, 10), 5);
    assert_eq!(s.days_of_cover, Some(2));
    assert_eq!(s.stockout_date, Some(d(2026, 5, 12)));
    assert!(s.reorder_urgent);
    assert_eq!(
        forecast_stockout(0, &[4.0], d(2026, 5, 10), 3).days_of_cover,
        Some(0)
    );
    assert_eq!(
        forecast_stockout(50, &[0.0, 0.0], d(2026, 5, 10), 3).days_of_cover,
        None
    );
}

#[test]
fn lab_explainer_adds_disclaimer_and_critical_escalation() {
    let norm = explain_lab_result("718-7", "13.5 g/dL", "12-16 g/dL", AbnormalFlag::Normal);
    assert_eq!(norm.analyte_name, "Hemoglobin");
    assert_eq!(norm.disclaimer, MANDATORY_DISCLAIMER);
    assert!(norm.urgent_escalation.is_none());

    let hi = explain_lab_result("K", "6.8 mmol/L", "3.5-5.0", AbnormalFlag::CriticalHigh);
    assert_eq!(hi.urgent_escalation, Some(CRITICAL_ESCALATION));
    assert_eq!(hi.disclaimer, MANDATORY_DISCLAIMER);

    let lo = explain_lab_result("PLT", "18000 /uL", "150k-450k", AbnormalFlag::CriticalLow);
    assert_eq!(lo.urgent_escalation, Some(CRITICAL_ESCALATION));

    let high = explain_lab_result("GLU", "180 mg/dL", "70-100", AbnormalFlag::High);
    assert!(high.summary.contains("above") && high.urgent_escalation.is_none());

    let unk = explain_lab_result("CUSTOM_99", "4.2", "5.0-9.0", AbnormalFlag::Low);
    assert!(unk.analyte_name == "CUSTOM_99" && unk.summary.contains("below"));
}
