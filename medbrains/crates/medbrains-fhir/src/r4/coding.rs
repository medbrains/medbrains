use serde::{Deserialize, Serialize};

use crate::terminology::display_or;

/// FHIR `Coding` — a single code from a terminology system.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Coding {
    /// Terminology system URI.
    /// LOINC: "<http://loinc.org>"
    /// SNOMED CT: "<http://snomed.info/sct>"
    /// ICD-10: "<http://hl7.org/fhir/sid/icd-10>"
    /// `RxNorm`: "<http://www.nlm.nih.gov/research/umls/rxnorm>"
    /// ATC: "<http://www.whocc.no/atc>"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system: Option<String>,

    pub code: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub display: Option<String>,
}

/// FHIR `CodeableConcept` — a code drawn from one or more terminology
/// systems plus optional human-readable text.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeableConcept {
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub coding: Vec<Coding>,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

impl CodeableConcept {
    pub fn from_text(text: impl Into<String>) -> Self {
        Self {
            coding: Vec::new(),
            text: Some(text.into()),
        }
    }

    /// One coding plus `text`. The coding carries the code system's official
    /// display when `terminology` knows it; `text` keeps the hospital's
    /// wording, so the validator accepts the display and nothing is lost.
    pub fn from_coding(
        system: impl Into<String>,
        code: impl Into<String>,
        text: impl Into<String>,
    ) -> Self {
        Self::coded(Some(system.into()), code, text)
    }

    /// `from_coding` for a code whose system may be unknown (an internal
    /// code goes out without one, and keeps the hospital's wording).
    pub fn coded(system: Option<String>, code: impl Into<String>, text: impl Into<String>) -> Self {
        let (code, text) = (code.into(), text.into());
        let display = display_or(system.as_deref().unwrap_or_default(), &code, &text);
        Self {
            coding: vec![Coding {
                display: Some(display.to_owned()),
                system,
                code,
            }],
            text: Some(text),
        }
    }
}

#[cfg(test)]
mod tests {
    use chrono::Utc;
    use uuid::Uuid;

    use super::CodeableConcept;
    use crate::mapper::{ICD10_SYSTEM, LOINC_SYSTEM, ObservationView, observation_to_fhir};

    #[test]
    fn a_known_code_carries_the_official_display_and_keeps_the_hospital_text() {
        let c = CodeableConcept::from_coding(ICD10_SYSTEM, "K35.8", "Acute appendicitis");
        assert_eq!(
            c.coding[0].display.as_deref(),
            Some("Acute appendicitis, other and unspecified")
        );
        assert_eq!(c.text.as_deref(), Some("Acute appendicitis"));
    }

    #[test]
    fn an_unknown_code_keeps_the_hospital_wording_as_its_display() {
        let c = CodeableConcept::from_coding(LOINC_SYSTEM, "2345-7", "Glucose");
        assert_eq!(c.coding[0].display.as_deref(), Some("Glucose"));
        assert_eq!(c.text.as_deref(), Some("Glucose"));
    }

    #[test]
    fn an_observation_carries_the_loinc_display_and_the_hospital_test_name() {
        let view = |code: &str| ObservationView {
            id: Uuid::new_v4(),
            patient_id: Uuid::new_v4(),
            encounter_id: None,
            code: code.into(),
            display: "Hb".into(),
            category: "laboratory".into(),
            effective_at: Utc::now(),
            value_numeric: Some(1.0),
            unit: None,
            value_string: None,
            status: "final".into(),
            abnormal_flag: None,
        };
        let hb = observation_to_fhir(&view("718-7")).code;
        assert_eq!(
            hb.coding[0].display.as_deref(),
            Some("Hemoglobin [Mass/volume] in Blood")
        );
        assert_eq!(hb.text.as_deref(), Some("Hb"));
        let internal = observation_to_fhir(&view("123")).code;
        assert_eq!(internal.coding[0].system, None);
        assert_eq!(internal.coding[0].display.as_deref(), Some("Hb"));
    }
}
