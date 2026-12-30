#![cfg(test)]

use super::{
    CLSI_M39_MIN_ISOLATES, CultureIsolateRow, SusceptibilityInterpretation,
    compute_cumulative_antibiogram, interpret_mic_breakpoint,
};

/// Helper constructing a `CultureIsolateRow` for concise antibiogram tests.
fn row(
    patient_id: &str,
    organism: &str,
    antibiotic: &str,
    interpretation: SusceptibilityInterpretation,
    ts: i64,
) -> CultureIsolateRow {
    CultureIsolateRow {
        patient_id: patient_id.to_string(),
        organism: organism.to_string(),
        antibiotic: antibiotic.to_string(),
        interpretation,
        mic_mg_l: None,
        zone_mm: None,
        collected_at_epoch_secs: ts,
    }
}

/// Empty isolate input produces an empty antibiogram without panicking.
#[test]
fn empty_rows_produce_empty_antibiogram() {
    assert_eq!(compute_cumulative_antibiogram(&[]).len(), 0);
}

/// CLSI M39 deduplicates repeat isolates for the same patient and organism, keeping the earliest.
#[test]
fn deduplicates_first_isolate_per_patient_per_organism() {
    let rows = vec![
        // Patient 1 first isolate at t=100: Susceptible to Meropenem, Resistant to Ampicillin
        row(
            "P1",
            "Escherichia coli",
            "Meropenem",
            SusceptibilityInterpretation::Susceptible,
            100,
        ),
        row(
            "P1",
            "Escherichia coli",
            "Ampicillin",
            SusceptibilityInterpretation::Resistant,
            100,
        ),
        // Patient 1 repeat isolate at t=200: acquired resistance — must be ignored by CLSI M39
        row(
            "P1",
            "Escherichia coli",
            "Meropenem",
            SusceptibilityInterpretation::Resistant,
            200,
        ),
        // Patient 2 first isolate at t=150: Resistant to Meropenem
        row(
            "P2",
            "Escherichia coli",
            "Meropenem",
            SusceptibilityInterpretation::Resistant,
            150,
        ),
        // Patient 1 different organism at t=300: kept because organism differs
        row(
            "P1",
            "Klebsiella pneumoniae",
            "Meropenem",
            SusceptibilityInterpretation::Susceptible,
            300,
        ),
    ];

    let cells = compute_cumulative_antibiogram(&rows);
    assert_eq!(cells.len(), 3);

    // Deterministic order: (E. coli, Ampicillin), (E. coli, Meropenem), (K. pneumoniae, Meropenem)
    assert_eq!(cells[0].organism, "Escherichia coli");
    assert_eq!(cells[0].antibiotic, "Ampicillin");
    assert_eq!(cells[0].tested_count, 1);
    assert!((cells[0].susceptible_pct - 0.0).abs() < f64::EPSILON);

    assert_eq!(cells[1].organism, "Escherichia coli");
    assert_eq!(cells[1].antibiotic, "Meropenem");
    assert_eq!(cells[1].tested_count, 2);
    assert_eq!(cells[1].susceptible_count, 1);
    assert_eq!(cells[1].resistant_count, 1);
    assert!((cells[1].susceptible_pct - 50.0).abs() < f64::EPSILON);
    assert!(cells[1].low_confidence_clsi_m39);

    assert_eq!(cells[2].organism, "Klebsiella pneumoniae");
    assert_eq!(cells[2].tested_count, 1);
    assert!((cells[2].susceptible_pct - 100.0).abs() < f64::EPSILON);
}

/// Sample size boundary: 29 isolates is flagged low-confidence; 30 isolates clears the flag.
#[test]
fn clsi_m39_thirty_isolate_threshold() {
    let mut rows = Vec::new();
    for idx in 0..29 {
        let interp = if idx < 24 {
            SusceptibilityInterpretation::Susceptible
        } else {
            SusceptibilityInterpretation::Resistant
        };
        rows.push(row(
            &format!("P{idx}"),
            "Staphylococcus aureus",
            "Vancomycin",
            interp,
            1_000 + i64::from(idx),
        ));
    }

    let under = compute_cumulative_antibiogram(&rows);
    assert_eq!(under.len(), 1);
    assert_eq!(under[0].tested_count, CLSI_M39_MIN_ISOLATES - 1);
    assert!(under[0].low_confidence_clsi_m39);

    rows.push(row(
        "P29",
        "Staphylococcus aureus",
        "Vancomycin",
        SusceptibilityInterpretation::Susceptible,
        1_029,
    ));
    let at_threshold = compute_cumulative_antibiogram(&rows);
    assert_eq!(at_threshold[0].tested_count, CLSI_M39_MIN_ISOLATES);
    assert!(!at_threshold[0].low_confidence_clsi_m39);
    assert!((at_threshold[0].susceptible_pct - 83.3).abs() < f64::EPSILON);
}

/// Duplicate antibiotic rows on the same first isolate are deduplicated.
#[test]
fn ignores_duplicate_rows_on_same_first_isolate_and_blank_labels() {
    let rows = vec![
        row(
            "P1",
            "Pseudomonas aeruginosa",
            "Cefepime",
            SusceptibilityInterpretation::Susceptible,
            500,
        ),
        row(
            "P1",
            "Pseudomonas aeruginosa",
            "Cefepime",
            SusceptibilityInterpretation::Resistant,
            500,
        ),
        row(
            " ",
            "Pseudomonas aeruginosa",
            "Cefepime",
            SusceptibilityInterpretation::Resistant,
            500,
        ),
    ];

    let cells = compute_cumulative_antibiogram(&rows);
    assert_eq!(cells.len(), 1);
    assert_eq!(cells[0].tested_count, 1);
    assert_eq!(cells[0].susceptible_count, 1);
}

/// MIC breakpoint helper categorizes S / I / R and rejects invalid thresholds.
#[test]
fn mic_breakpoint_interpretation() {
    assert_eq!(
        interpret_mic_breakpoint(1.0, 2.0, 8.0),
        Some(SusceptibilityInterpretation::Susceptible)
    );
    assert_eq!(
        interpret_mic_breakpoint(4.0, 2.0, 8.0),
        Some(SusceptibilityInterpretation::Intermediate)
    );
    assert_eq!(
        interpret_mic_breakpoint(8.0, 2.0, 8.0),
        Some(SusceptibilityInterpretation::Resistant)
    );
    assert_eq!(interpret_mic_breakpoint(-1.0, 2.0, 8.0), None);
    assert_eq!(interpret_mic_breakpoint(2.0, 8.0, 8.0), None);
    assert_eq!(interpret_mic_breakpoint(f64::NAN, 2.0, 8.0), None);
}
