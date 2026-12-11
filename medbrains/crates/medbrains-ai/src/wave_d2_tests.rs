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
    assert!(has(CodeSystem::Icd10, "A90") && has(CodeSystem::SnomedCt, "38362002"));
    assert!(has(CodeSystem::Loinc, "75377-2"));
    assert!(
        all.iter()
            .all(|c| !c.clinician_confirmed && c.confidence_pct >= 55)
    );

    let loinc = suggest_codes("hba1c", Some(CodeSystem::Loinc), 5);
    assert!(loinc.len() == 1 && loinc[0].code == "4548-4" && loinc[0].confidence_pct == 95);
    assert!(
        suggest_codes("   ", None, 5).is_empty() && suggest_codes("dengue", None, 0).is_empty()
    );
    assert!(suggest_codes("routine follow up", None, 5).is_empty());
    assert!(suggest_codes("a t", None, 5).is_empty());
    let hb = suggest_codes("hb", Some(CodeSystem::Loinc), 5);
    assert!(hb.len() == 1 && hb[0].code == "718-7");
}

#[test]
fn forecasting_covers_opd_bed_surge_and_pharmacy_stockout() {
    let opd = forecast_opd_wait_mins(&[20.0, f64::NAN, -5.0, 30.0, 42.0, 55.0]);
    assert!(opd.predicted_wait_mins >= 55 && opd.congestion_alert);
    assert!(!forecast_opd_wait_mins(&[]).congestion_alert);

    let beds = forecast_bed_occupancy(&[70, 78, 86, 92], 100);
    assert!(beds.occupancy_pct >= 85 && beds.surge_warning && beds.predicted_occupied <= 100);
    let zb = forecast_bed_occupancy(&[10], 0);
    assert!(zb.surge_warning && zb.predicted_occupied == 10 && zb.occupancy_pct == 100);

    let mut long_opd = vec![5.0; 170];
    long_opd.extend([60.0, 70.0, 80.0, 90.0]);
    assert!(forecast_opd_wait_mins(&long_opd).congestion_alert);

    let mut long_use = vec![1.0; 95];
    long_use.extend([40.0; 5]);
    assert!(forecast_stockout(10, &long_use, d(2026, 5, 10), 2).reorder_urgent);

    let s = forecast_stockout(30, &[5.0, 10.0, 15.0], d(2026, 5, 10), 5);
    assert!(
        s.days_of_cover == Some(2) && s.stockout_date == Some(d(2026, 5, 12)) && s.reorder_urgent
    );
    assert_eq!(
        forecast_stockout(0, &[4.0], d(2026, 5, 10), 3).days_of_cover,
        Some(0)
    );
    let no_use = forecast_stockout(50, &[0.0, 0.0], d(2026, 5, 10), 3);
    assert!(no_use.days_of_cover.is_none() && !no_use.reorder_urgent);
    assert!(forecast_stockout(0, &[0.0, 0.0], d(2026, 5, 10), 3).reorder_urgent);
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
