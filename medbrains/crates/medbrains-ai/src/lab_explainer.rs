//! Patient-friendly plain-language lab result explanations (never diagnosing or prescribing).

use serde::{Deserialize, Serialize};

pub const MANDATORY_DISCLAIMER: &str = "General information only, not a diagnosis or prescription. Please discuss your results with your doctor.";
pub const CRITICAL_ESCALATION: &str =
    "URGENT: Critical lab value. Contact your doctor or hospital care team immediately.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AbnormalFlag {
    Low,
    Normal,
    High,
    CriticalLow,
    CriticalHigh,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PatientLabExplanation {
    pub analyte_name: String,
    pub summary: String,
    pub next_step: String,
    pub disclaimer: &'static str,
    pub urgent_escalation: Option<&'static str>,
}

const ANALYTES: &str = "\
HGB,HB,718-7|Hemoglobin|oxygen-carrying protein in red blood cells;\
HBA1C,4548-4|HbA1c|average blood sugar over 2 to 3 months;\
CREAT,2160-0|Serum Creatinine|kidney waste filtration marker;\
GLU,FBS,1558-6|Blood Glucose|sugar level in your blood;\
PLT,777-3|Platelet Count|cells that help your blood clot;\
K,2823-3|Serum Potassium|mineral for heart and muscle function;\
TSH,3016-3|TSH|thyroid gland activity marker";

/// Builds a deterministic, patient-readable explanation with mandatory doctor disclaimer.
pub fn explain_lab_result(
    code: &str,
    value: &str,
    reference: &str,
    flag: AbnormalFlag,
) -> PatientLabExplanation {
    let t = code.trim();
    let up = t.to_ascii_uppercase();
    let found = ANALYTES.split(';').find_map(|row| {
        let mut p = row.split('|');
        let (keys, name, desc) = (p.next()?, p.next()?, p.next()?);
        keys.split(',').any(|k| k == up).then_some((name, desc))
    });
    let (name, purpose) = found.unwrap_or((
        if t.is_empty() { "Lab Result" } else { t },
        "test ordered by your care team",
    ));
    let (lvl, step, esc) = match flag {
        AbnormalFlag::Normal => (
            "within range",
            "Review at your next routine doctor visit.",
            None,
        ),
        AbnormalFlag::Low => (
            "below range",
            "Share with your doctor to plan follow-up.",
            None,
        ),
        AbnormalFlag::High => (
            "above range",
            "Share with your doctor to plan follow-up.",
            None,
        ),
        AbnormalFlag::CriticalLow => (
            "critically low",
            "Contact your doctor or hospital right away.",
            Some(CRITICAL_ESCALATION),
        ),
        AbnormalFlag::CriticalHigh => (
            "critically high",
            "Contact your doctor or hospital right away.",
            Some(CRITICAL_ESCALATION),
        ),
    };
    let summary = format!(
        "{name} ({purpose}) is {} — {lvl} (ref: {}).",
        value.trim(),
        reference.trim()
    );
    PatientLabExplanation {
        analyte_name: name.to_owned(),
        summary,
        next_step: step.to_owned(),
        disclaimer: MANDATORY_DISCLAIMER,
        urgent_escalation: esc,
    }
}
