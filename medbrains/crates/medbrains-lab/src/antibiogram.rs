//! Clinical microbiology AST/MIC interpretation and CLSI M39 cumulative antibiogram (`MB-263`).
//!
//! Implements CLSI M39 rules:
//! - Deduplicate to the **first isolate per patient per organism** in the analysis period so
//!   repeat cultures from the same inpatient do not skew institutional susceptibility rates.
//! - Flag any organism–antibiotic pair with fewer than 30 unique first isolates
//!   (`CLSI_M39_MIN_ISOLATES`) as `low_confidence_clsi_m39`.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

/// Minimum first-isolate sample size required by CLSI M39 for a statistically reliable `%S`.
pub const CLSI_M39_MIN_ISOLATES: usize = 30;

/// Maximum culture rows processed in a single cumulative antibiogram aggregation call.
pub const MAX_ANTIBIOGRAM_ROWS: usize = 100_000;

/// Standardized antimicrobial susceptibility test (AST) interpretation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SusceptibilityInterpretation {
    /// Organism is inhibited by achievable antimicrobial concentrations (`S`).
    Susceptible,
    /// Clinical efficacy uncertain or dose-dependent (`I` / `SDD`).
    Intermediate,
    /// Organism is not inhibited by normally achievable concentrations (`R`).
    Resistant,
}

/// One organism–antibiotic susceptibility row from a verified microbiology culture.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CultureIsolateRow {
    /// Unique patient identifier used for CLSI M39 first-isolate deduplication.
    pub patient_id: String,
    /// Normalized organism name (e.g., `"Escherichia coli"`).
    pub organism: String,
    /// Normalized antimicrobial agent name (e.g., `"Meropenem"`).
    pub antibiotic: String,
    /// Final categorical AST interpretation (`S`, `I`, or `R`).
    pub interpretation: SusceptibilityInterpretation,
    /// Optional Minimum Inhibitory Concentration in mg/L (`µg/mL`).
    pub mic_mg_l: Option<f64>,
    /// Optional Kirby-Bauer disk diffusion zone diameter in mm.
    pub zone_mm: Option<f64>,
    /// Specimen collection timestamp as Unix epoch seconds for first-isolate ordering.
    pub collected_at_epoch_secs: i64,
}

/// Aggregated organism × antibiotic cell in a cumulative hospital antibiogram.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AntibiogramCell {
    /// Organism name.
    pub organism: String,
    /// Antimicrobial agent name.
    pub antibiotic: String,
    /// Count of deduplicated first isolates tested against this antibiotic.
    pub tested_count: usize,
    /// Count of susceptible (`S`) first isolates.
    pub susceptible_count: usize,
    /// Count of intermediate (`I`) first isolates.
    pub intermediate_count: usize,
    /// Count of resistant (`R`) first isolates.
    pub resistant_count: usize,
    /// Percentage of first isolates testing susceptible (`0.0..=100.0`), rounded to 1 decimal.
    pub susceptible_pct: f64,
    /// True when `tested_count < CLSI_M39_MIN_ISOLATES` (30), per CLSI M39 guidance.
    pub low_confidence_clsi_m39: bool,
}

/// Internal tally bucket for one `(organism, antibiotic)` pair.
#[derive(Default)]
struct CellTally {
    tested: usize,
    susceptible: usize,
    intermediate: usize,
    resistant: usize,
}

/// Trims and validates a non-empty key label, returning `None` if blank.
fn normalize_label(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Converts a susceptible numerator and total denominator into `%S` rounded to 1 decimal place.
fn compute_susceptible_pct(susceptible: usize, tested: usize) -> f64 {
    if tested == 0 {
        return 0.0;
    }
    let s = u32::try_from(susceptible).map_or(f64::MAX, f64::from);
    let n = u32::try_from(tested).map_or(f64::MAX, f64::from);
    ((s * 1000.0) / n).round() / 10.0
}

/// Interprets an MIC value (mg/L) against CLSI susceptible and resistant breakpoints.
///
/// Returns `None` when any input is non-finite, negative, or `susceptible_max >= resistant_min`.
#[must_use]
pub fn interpret_mic_breakpoint(
    mic_mg_l: f64,
    susceptible_max: f64,
    resistant_min: f64,
) -> Option<SusceptibilityInterpretation> {
    if !mic_mg_l.is_finite()
        || !susceptible_max.is_finite()
        || !resistant_min.is_finite()
        || mic_mg_l < 0.0
        || susceptible_max < 0.0
        || susceptible_max >= resistant_min
    {
        return None;
    }
    if mic_mg_l <= susceptible_max {
        Some(SusceptibilityInterpretation::Susceptible)
    } else if mic_mg_l >= resistant_min {
        Some(SusceptibilityInterpretation::Resistant)
    } else {
        Some(SusceptibilityInterpretation::Intermediate)
    }
}

/// Finds the earliest collection timestamp for each `(patient_id, organism)` pair.
fn first_isolate_timestamps(rows: &[CultureIsolateRow]) -> HashMap<(String, String), i64> {
    let mut earliest: HashMap<(String, String), i64> = HashMap::new();
    for row in rows.iter().take(MAX_ANTIBIOGRAM_ROWS) {
        let Some(patient) = normalize_label(&row.patient_id) else {
            continue;
        };
        let Some(organism) = normalize_label(&row.organism) else {
            continue;
        };
        earliest
            .entry((patient, organism))
            .and_modify(|ts| {
                if row.collected_at_epoch_secs < *ts {
                    *ts = row.collected_at_epoch_secs;
                }
            })
            .or_insert(row.collected_at_epoch_secs);
    }
    earliest
}

/// Records one deduplicated susceptibility observation into the organism–antibiotic tally map.
fn record_tally(
    tallies: &mut BTreeMap<(String, String), CellTally>,
    organism: String,
    antibiotic: String,
    interpretation: SusceptibilityInterpretation,
) {
    let entry = tallies.entry((organism, antibiotic)).or_default();
    entry.tested += 1;
    match interpretation {
        SusceptibilityInterpretation::Susceptible => entry.susceptible += 1,
        SusceptibilityInterpretation::Intermediate => entry.intermediate += 1,
        SusceptibilityInterpretation::Resistant => entry.resistant += 1,
    }
}

/// Computes a CLSI M39 cumulative antibiogram from raw culture susceptibility rows.
///
/// Only the earliest isolate per `(patient_id, organism)` is included (matching its earliest
/// `collected_at_epoch_secs`), and duplicate `(patient_id, organism, antibiotic)` entries on that
/// first isolate are counted once. Output is deterministically ordered by `(organism, antibiotic)`.
#[must_use]
pub fn compute_cumulative_antibiogram(rows: &[CultureIsolateRow]) -> Vec<AntibiogramCell> {
    let earliest = first_isolate_timestamps(rows);
    let mut seen_drug: HashSet<(String, String, String)> = HashSet::new();
    let mut tallies: BTreeMap<(String, String), CellTally> = BTreeMap::new();

    for row in rows.iter().take(MAX_ANTIBIOGRAM_ROWS) {
        let (Some(patient), Some(organism), Some(antibiotic)) = (
            normalize_label(&row.patient_id),
            normalize_label(&row.organism),
            normalize_label(&row.antibiotic),
        ) else {
            continue;
        };
        if earliest.get(&(patient.clone(), organism.clone())) != Some(&row.collected_at_epoch_secs)
        {
            continue;
        }
        if !seen_drug.insert((patient, organism.clone(), antibiotic.clone())) {
            continue;
        }
        record_tally(&mut tallies, organism, antibiotic, row.interpretation);
    }

    tallies
        .into_iter()
        .map(|((organism, antibiotic), tally)| AntibiogramCell {
            organism,
            antibiotic,
            tested_count: tally.tested,
            susceptible_count: tally.susceptible,
            intermediate_count: tally.intermediate,
            resistant_count: tally.resistant,
            susceptible_pct: compute_susceptible_pct(tally.susceptible, tally.tested),
            low_confidence_clsi_m39: tally.tested < CLSI_M39_MIN_ISOLATES,
        })
        .collect()
}

#[cfg(test)]
#[path = "antibiogram_tests.rs"]
mod antibiogram_tests;
