#![cfg(test)]
//! Clinical safety boundary tests: allergy, `ICD-10`/`ICD-11`, dose bounds, and `NHCX` `SLA`.

use chrono::{Duration, Utc};

use crate::allergy::{AllergyMatchKind, find_conflicts, match_drug_allergy};
use crate::diagnosis_coding::{DiagnosisCoding as Dc, icd_system_of_code};
use crate::dose_safety::{DoseDirection, evaluate_max_dose, evaluate_weight_dose, parse_amount};
use crate::nhcx::{CASHLESS_DECISION_MINUTES, DISCHARGE_DECISION_MINUTES, SlaState, preauth_sla};

/// Reverse substring match flags direct allergy when allergen label is longer than drug.
#[test]
fn allergy_reverse_substring_is_direct() {
    let h = match_drug_allergy("aspirin", "Aspirin 75mg");
    assert_eq!(h, Some((AllergyMatchKind::Direct, None)));
}
/// Mixed case and whitespace normalize cleanly; blank strings never match.
#[test]
fn allergy_whitespace_and_case_normalize() {
    let h = match_drug_allergy("  CeFtRiAxOnE 1g ", " PENICILLIN G ");
    assert_eq!(
        h,
        Some((AllergyMatchKind::CrossReactive, Some("beta-lactam".into())))
    );
    assert!(match_drug_allergy("  ", "penicillin").is_none());
    assert!(match_drug_allergy("cefixime", " \t ").is_none());
}
/// `NSAID` cross-reactivity flags diclofenac/ketorolac and ignores distinct classes.
#[test]
fn allergy_nsaid_and_cross_class_silence() {
    let n = Some((AllergyMatchKind::CrossReactive, Some("nsaid".into())));
    assert_eq!(match_drug_allergy("Diclofenac 50mg", "Aspirin"), n);
    assert_eq!(match_drug_allergy("Ketorolac 10mg", "Ibuprofen"), n);
    assert!(match_drug_allergy("Cotrimoxazole DS", "Penicillin").is_none());
}
/// `find_conflicts` emits at most one conflict per drug, stopping at the first hit.
#[test]
fn allergy_find_conflicts_first_hit_wins() {
    let ds = vec!["Cefixime 200mg".into(), "Paracetamol".into()];
    let hits = find_conflicts(&ds, &["Penicillin".into(), "Cephalexin".into()]);
    assert!(hits.len() == 1 && hits[0].allergen == "Penicillin");
    assert_eq!(hits[0].kind, AllergyMatchKind::CrossReactive);
}
/// Diagnosis coding labels match modes and allow `SNOMED` while refusing unknown systems.
#[test]
fn diagnosis_coding_labels_and_snomed() {
    assert!(Dc::Icd11.label() == "ICD-11" && Dc::Icd10.label() == "ICD-10");
    assert_eq!(Dc::Both.label(), "ICD-11 and ICD-10");
    for m in [Dc::Icd11, Dc::Icd10, Dc::Both] {
        assert!(m.allows("snomed") && !m.allows("ICD11") && !m.allows("cpt"));
    }
}
/// `icd_system_of_code` trims whitespace, requires length >= 3, and splits `ICD-10`/`ICD-11`.
#[test]
fn diagnosis_coding_shape_boundaries() {
    let f = icd_system_of_code;
    assert!(f("  A90 ") == Some("icd10") && f("\t1A00.0\n") == Some("icd11"));
    assert!(f("BA00") == Some("icd11") && f("A9").is_none() && f("123").is_none());
}
/// `parse_amount` parses signed/unitless values and rejects malformed prefixes.
#[test]
fn dose_parse_amount_edge_cases() {
    assert_eq!(parse_amount("+500 MG"), Some((500.0, "mg".into())));
    assert_eq!(parse_amount("-2.5 ml"), Some((-2.5, "ml".into())));
    assert_eq!(parse_amount("500"), Some((500.0, String::new())));
    assert!(parse_amount(".").is_none() && parse_amount("1.2.3 mg").is_none());
}
/// `evaluate_max_dose` converts `l`/`ml` and `gm`/`ug` aliases and rejects cross-family units.
#[test]
fn dose_max_aliases_and_rejections() {
    let v = evaluate_max_dose("0.5 l", 3, "1000 ml");
    assert!(v.is_some_and(|h| h.unit == "ml" && (h.total_per_day - 1500.0).abs() < 1e-6));
    assert!(evaluate_max_dose("1 gm", 5, "4000 mg").is_some());
    assert!(evaluate_max_dose("1500 ug", 2, "2 mg").is_some());
    assert!(evaluate_max_dose("1000 ml", 2, "1 kg").is_none());
}
/// Paediatric weight-based dose is silent at exact +/-25% and flags strictly outside.
#[test]
fn dose_weight_exact_tolerance_and_non_positive() {
    let w = |dose: &str, f: u32, kg: f64, pk: &str| evaluate_weight_dose(dose, f, kg, pk);
    assert!(w("375 mg", 1, 20.0, "15 mg").is_none() && w("225 mg", 1, 20.0, "15 mg").is_none());
    assert!(w("376 mg", 1, 20.0, "15 mg").is_some_and(|a| a.direction == DoseDirection::Over));
    assert!(w("224 mg", 1, 20.0, "15 mg").is_some_and(|a| a.direction == DoseDirection::Under));
    assert!(w("100 mg", 2, -5.0, "15 mg").is_none() && w("100 mg", 0, 20.0, "15 mg").is_none());
}
/// `NHCX` `preauth_sla` enforces exact 60/180-min boundaries and clamps negative skew to 0.
#[test]
fn nhcx_preauth_sla_boundaries_and_skew() {
    let now = Utc::now();
    let (c, d) = (CASHLESS_DECISION_MINUTES, DISCHARGE_DECISION_MINUTES);
    let st = |dis, mins, dec| preauth_sla(dis, Some(now - Duration::minutes(mins)), dec, now).state;
    assert_eq!(st(false, c, None), SlaState::Running);
    assert_eq!(st(false, c, Some(now)), SlaState::Met);
    assert_eq!(st(true, d, Some(now)), SlaState::Met);
    assert_eq!(st(true, d + 1, Some(now)), SlaState::Breached);
    let s = preauth_sla(false, Some(now + Duration::minutes(10)), None, now);
    assert!(s.elapsed_minutes == Some(0) && s.state == SlaState::Running);
}
