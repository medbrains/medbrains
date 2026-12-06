//! Official display names for the codes our bundles send.
//!
//! The HL7 validator refuses a `Coding.display` that is not one of the code
//! system's own displays, and a refused coding then fails its profile slice
//! ("Unable to find a profile match"). A hospital's wording ("Haemoglobin",
//! "CBC") belongs in `CodeableConcept.text`; the coding carries the name the
//! code system gives.
//!
//! Every row was checked with `$lookup` on tx.fhir.org (LOINC 2.83, SNOMED CT
//! International 2026-07-01, WHO ICD-10 2019) on 2026-12-06. Add a row only
//! from such a lookup, never from memory.

use crate::mapper::{ICD10_SYSTEM, LOINC_SYSTEM, SNOMED_SYSTEM};

/// `(system, code, official display)`.
const DISPLAYS: &[(&str, &str, &str)] = &[
    (LOINC_SYSTEM, "8648-8", "Hospital course note"),
    (
        LOINC_SYSTEM,
        "58410-2",
        "CBC panel - Blood by Automated count",
    ),
    (LOINC_SYSTEM, "718-7", "Hemoglobin [Mass/volume] in Blood"),
    (
        SNOMED_SYSTEM,
        "836374004",
        "Hepatitis B virus antigen-containing vaccine product",
    ),
    (
        ICD10_SYSTEM,
        "K35.8",
        "Acute appendicitis, other and unspecified",
    ),
];

/// The code system's own display for `code`, when the table holds it.
#[must_use]
pub fn official_display(system: &str, code: &str) -> Option<&'static str> {
    // ponytail: linear scan over a handful of rows; a loaded terminology
    // table replaces this when codes come by the thousand.
    DISPLAYS
        .iter()
        .find(|(s, c, _)| *s == system && *c == code.trim())
        .map(|(_, _, d)| *d)
}

/// The display a coding carries: the official one when known, else the
/// caller's (a catalogue's display or, failing that, the hospital's wording).
#[must_use]
pub fn display_or<'a>(system: &str, code: &str, fallback: &'a str) -> &'a str {
    official_display(system, code).unwrap_or(fallback)
}

#[cfg(test)]
mod tests {
    use super::{display_or, official_display};
    use crate::mapper::{ICD10_SYSTEM, LOINC_SYSTEM, SNOMED_SYSTEM};

    #[test]
    fn each_code_carries_its_official_display() {
        for (system, code, display) in [
            (LOINC_SYSTEM, "8648-8", "Hospital course note"),
            (
                LOINC_SYSTEM,
                "58410-2",
                "CBC panel - Blood by Automated count",
            ),
            (LOINC_SYSTEM, "718-7", "Hemoglobin [Mass/volume] in Blood"),
            (
                SNOMED_SYSTEM,
                "836374004",
                "Hepatitis B virus antigen-containing vaccine product",
            ),
            (
                ICD10_SYSTEM,
                "K35.8",
                "Acute appendicitis, other and unspecified",
            ),
        ] {
            assert_eq!(official_display(system, code), Some(display), "{code}");
        }
    }

    #[test]
    fn the_hospital_course_section_uses_the_loinc_display() {
        let s = crate::nrces::sections::HOSPITAL_COURSE;
        assert_eq!(official_display(s.0, s.1), Some(s.2));
    }

    #[test]
    fn a_code_is_looked_up_only_in_its_own_system() {
        assert_eq!(official_display(SNOMED_SYSTEM, "718-7"), None);
        // K35.80 is ICD-10-CM; WHO ICD-10 has no such code.
        assert_eq!(official_display(ICD10_SYSTEM, "K35.80"), None);
        assert_eq!(display_or(LOINC_SYSTEM, "2345-7", "Glucose"), "Glucose");
    }
}
