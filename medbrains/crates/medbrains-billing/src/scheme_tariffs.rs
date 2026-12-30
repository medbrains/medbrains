//! Indian government scheme tariff importer & multi-procedure calculator (`MB-281`).
//!
//! Supports PM-JAY HBP 2.2, CGHS (NABH vs non-NABH rate toggle), ECHS, and state
//! health schemes (RGHS, MJPJAY, CMCHIS), plus cascading multi-procedure payable
//! calculations (default 100% primary, 50% secondary, 25% tertiary).

use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::str::FromStr;

/// Supported Indian public health scheme types.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GovtSchemeKind {
    Pmjay,
    Cghs,
    Echs,
    StateScheme,
}

/// One imported scheme procedure tariff entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SchemeTariffEntry {
    pub scheme: GovtSchemeKind,
    pub code: String,
    pub specialty: String,
    pub procedure_name: String,
    pub effective_rate: Decimal,
    pub stratification_pct: Decimal,
}

/// Cascading percentage weights for multiple procedures performed in one admission.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiProcedurePolicy {
    /// Percentages sorted by rank: e.g. `[100, 50, 25]` (tertiary applies to 3rd+).
    pub rank_percentages: Vec<u32>,
}

impl Default for MultiProcedurePolicy {
    fn default() -> Self {
        Self {
            rank_percentages: vec![100, 50, 25],
        }
    }
}

/// Parses CSV rows (`code,specialty,procedure_name,non_nabh_rate,nabh_rate,stratification_pct`)
/// selecting the NABH or non-NABH rate automatically based on hospital accreditation.
#[must_use]
pub fn parse_scheme_tariff_csv(
    csv_input: &str,
    scheme: GovtSchemeKind,
    is_nabh_accredited: bool,
) -> Vec<SchemeTariffEntry> {
    let mut out = Vec::new();
    for (idx, line) in csv_input.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() || (idx == 0 && trimmed.to_ascii_lowercase().starts_with("code,")) {
            continue;
        }
        let cols: Vec<&str> = trimmed.split(',').map(str::trim).collect();
        if cols.len() < 4 {
            continue;
        }
        let non_nabh = Decimal::from_str(cols[3]).unwrap_or(Decimal::ZERO);
        let nabh = cols
            .get(4)
            .and_then(|v| Decimal::from_str(v).ok())
            .unwrap_or(non_nabh);
        let strat = cols
            .get(5)
            .and_then(|v| Decimal::from_str(v).ok())
            .unwrap_or(Decimal::ZERO);
        let base = if is_nabh_accredited { nabh } else { non_nabh };
        let effective_rate = (base + (base * strat / Decimal::from(100))).round_dp(2); // world-ok: tariff minor-unit rounding
        out.push(SchemeTariffEntry {
            scheme,
            code: cols[0].to_string(),
            specialty: cols[1].to_string(),
            procedure_name: cols[2].to_string(),
            effective_rate,
            stratification_pct: strat,
        });
    }
    out
}

/// Computes total payable across multiple scheme procedures in one claim using
/// descending-rate cascading discounts (default 100% / 50% / 25%).
#[must_use]
pub fn compute_multi_procedure_payable(
    procedure_rates: &[Decimal],
    policy: &MultiProcedurePolicy,
) -> Decimal {
    let mut sorted = procedure_rates.to_vec();
    sorted.sort_by(|a, b| b.cmp(a));
    let fallback = policy.rank_percentages.last().copied().unwrap_or(100);
    let hundred = Decimal::from(100);
    sorted
        .iter()
        .enumerate()
        .map(|(i, rate)| {
            let pct = policy.rank_percentages.get(i).copied().unwrap_or(fallback);
            (*rate * Decimal::from(pct) / hundred).round_dp(2) // world-ok: tariff minor-unit rounding
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::{
        GovtSchemeKind, MultiProcedurePolicy, compute_multi_procedure_payable,
        parse_scheme_tariff_csv,
    };
    use rust_decimal::Decimal;
    use std::str::FromStr;

    /// Helper to parse decimal literals in scheme tariff tests.
    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap_or(Decimal::ZERO)
    }

    /// Parses CGHS/PM-JAY CSV and selects NABH vs non-NABH rates plus stratification.
    #[test]
    fn parses_scheme_csv_with_nabh_toggle_and_stratification() {
        let csv = "code,specialty,procedure_name,non_nabh_rate,nabh_rate,stratification_pct\n\
                   HBP-001,Cardiology,PTCA Single Stent,65000,74750,10\n\
                   CGHS-202,Ortho,Total Knee Replacement,110000,126500,0\n";
        let nabh = parse_scheme_tariff_csv(csv, GovtSchemeKind::Pmjay, true);
        assert_eq!(nabh.len(), 2);
        // 74,750 + 10% stratification = 82,225.00
        assert_eq!(nabh[0].effective_rate, dec("82225.00"));
        assert_eq!(nabh[1].effective_rate, dec("126500.00"));

        let non_nabh = parse_scheme_tariff_csv(csv, GovtSchemeKind::Cghs, false);
        assert_eq!(non_nabh[1].effective_rate, dec("110000.00"));
    }

    /// Applies 100% + 50% + 25% cascading multi-procedure rules sorted descending.
    #[test]
    fn computes_cascading_multi_procedure_payable() {
        let payable = compute_multi_procedure_payable(
            &[dec("20000"), dec("60000"), dec("40000")],
            &MultiProcedurePolicy::default(),
        );
        // 60,000 * 100% + 40,000 * 50% + 20,000 * 25% = 60,000 + 20,000 + 5,000 = 85,000
        assert_eq!(payable, dec("85000.00"));
    }
}
