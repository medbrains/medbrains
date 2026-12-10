//! Deterministic offline clinical coding helper (ICD-10, SNOMED-CT, LOINC) with draft-only output.

use serde::{Deserialize, Serialize};
use std::cmp::Reverse;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum CodeSystem {
    Icd10,
    SnomedCt,
    Loinc,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CodeCandidate {
    pub system: CodeSystem,
    pub code: &'static str,
    pub display: &'static str,
    pub confidence_pct: u8,
    pub clinician_confirmed: bool,
}

const CATALOG: &str = "\
icd10|A90|Dengue fever|dengue ns1;snomed|38362002|Dengue|dengue ns1;\
icd10|E11.9|Type 2 diabetes|diabetes t2dm dm2 sugar;snomed|44054006|Diabetes type 2|diabetes t2dm;\
icd10|I10|Essential hypertension|hypertension htn bp;snomed|59621000|Hypertension|hypertension htn;\
icd10|A15.0|Pulmonary TB|tuberculosis tb afb;snomed|154283005|Pulmonary TB|tuberculosis tb;\
icd10|A01.0|Typhoid fever|typhoid widal;icd10|B54|Malaria|malaria plasmodium;\
icd10|J18.9|Pneumonia|pneumonia cap lrti;snomed|80146002|Appendectomy|appendectomy appendicitis;\
snomed|11466000|Cesarean section|cesarean caesarean lscs;loinc|718-7|Hemoglobin|hemoglobin hb hgb cbc;\
loinc|4548-4|HbA1c|hba1c a1c glycated diabetes;loinc|2160-0|Creatinine|creatinine creat kft rft;\
loinc|1558-6|Fasting glucose|glucose fbs sugar;loinc|75377-2|Dengue NS1 Ag|dengue ns1 antigen;\
loinc|777-3|Platelets|platelet platelets plt cbc;icd10|N39.0|Urinary tract infection|uti urinary";

/// Suggests draft ICD-10, SNOMED-CT, and LOINC candidates; `clinician_confirmed` is always `false`.
pub fn suggest_codes(query: &str, want: Option<CodeSystem>, max: usize) -> Vec<CodeCandidate> {
    let q = query.trim().to_ascii_lowercase();
    let toks: Vec<&str> = q
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .take(16)
        .collect();
    if toks.is_empty() || max == 0 {
        return Vec::new();
    }
    let mut hits = Vec::new();
    for row in CATALOG.split(';') {
        let mut p = row.split('|');
        let (Some(s), Some(code), Some(display), Some(kws)) =
            (p.next(), p.next(), p.next(), p.next())
        else {
            continue;
        };
        let system = match s {
            "icd10" => CodeSystem::Icd10,
            "snomed" => CodeSystem::SnomedCt,
            _ => CodeSystem::Loinc,
        };
        if want.is_some_and(|w| w != system) {
            continue;
        }
        let m = toks
            .iter()
            .filter(|t| {
                kws.split(' ')
                    .any(|k| k == **t || (t.len() >= 4 && k.starts_with(**t)))
            })
            .count();
        if m == 0 {
            continue;
        }
        let exact = kws.split(' ').any(|k| k == q) || display.eq_ignore_ascii_case(&q);
        let confidence_pct = if exact {
            95
        } else {
            (55 + m * 35 / toks.len()).min(92) as u8
        };
        hits.push(CodeCandidate {
            system,
            code,
            display,
            confidence_pct,
            clinician_confirmed: false,
        });
    }
    hits.sort_by_key(|c| (Reverse(c.confidence_pct), c.code));
    hits.truncate(max.min(20));
    hits
}
