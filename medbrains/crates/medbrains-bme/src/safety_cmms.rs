//! Biomedical CMMS & Critical Utility Safety Engine (`MB-271`).
//!
//! Covers UDI registration checks, IEC 62353 Electrical Safety Test & AERB radiation
//! compliance status, AMC/CMC uptime SLA penalty calculation, and blood-bank / vaccine
//! cold-chain (2–8°C) auto-quarantine rules.

use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

/// Statutory & safety compliance status of a biomedical asset.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AssetSafetyStatus {
    Compliant,
    DueSoon,
    OverdueLocked,
}

/// Asset safety audit input (IEC 62353 EST + AERB QA for X-Ray/CT/CathLab).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetComplianceInput {
    pub udi_di: String,
    pub iec62353_next_due: NaiveDate,
    pub aerb_qa_next_due: Option<NaiveDate>,
}

/// Evaluates whether a biomedical device passes IEC 62353 & AERB compliance on `today`.
#[must_use]
pub fn evaluate_asset_safety(input: &AssetComplianceInput, today: NaiveDate) -> AssetSafetyStatus {
    let soon_cutoff = today + chrono::Duration::days(30);
    let iec_overdue = input.iec62353_next_due < today;
    let aerb_overdue = input.aerb_qa_next_due.is_some_and(|d| d < today);
    if iec_overdue || aerb_overdue || input.udi_di.trim().is_empty() {
        return AssetSafetyStatus::OverdueLocked;
    }
    let iec_soon = input.iec62353_next_due <= soon_cutoff;
    let aerb_soon = input.aerb_qa_next_due.is_some_and(|d| d <= soon_cutoff);
    if iec_soon || aerb_soon {
        AssetSafetyStatus::DueSoon
    } else {
        AssetSafetyStatus::Compliant
    }
}

/// Computes AMC/CMC vendor SLA penalty when equipment uptime falls below guaranteed SLA.
#[must_use]
pub fn compute_amc_sla_penalty(
    annual_contract_value: Decimal,
    guaranteed_uptime_pct: Decimal,
    actual_uptime_pct: Decimal,
    penalty_pct_per_point_shortfall: Decimal,
) -> Decimal {
    if actual_uptime_pct >= guaranteed_uptime_pct {
        return Decimal::ZERO;
    }
    let shortfall = guaranteed_uptime_pct - actual_uptime_pct;
    let penalty_pct = (shortfall * penalty_pct_per_point_shortfall).min(Decimal::from(25));
    (annual_contract_value * penalty_pct / Decimal::from(100)).round_dp(2) // world-ok: contract currency minor-unit rounding
}

/// Cold-chain excursion evaluation for blood bank / vaccine refrigerators (2.0°C–8.0°C).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ColdChainDecision {
    pub auto_quarantine_stock: bool,
    pub reason: String,
}

/// Evaluates a cold-chain temperature reading (`temp_c_x10`, e.g. `45` = 4.5°C) and duration.
#[must_use]
pub fn evaluate_cold_chain_excursion(
    temp_c_x10: i16,
    excursion_minutes: u32,
    min_c_x10: i16,
    max_c_x10: i16,
) -> ColdChainDecision {
    let out_of_range = temp_c_x10 < min_c_x10 || temp_c_x10 > max_c_x10;
    if !out_of_range {
        return ColdChainDecision {
            auto_quarantine_stock: false,
            reason: "within_safe_band".to_string(),
        };
    }
    if excursion_minutes >= 30 || temp_c_x10 <= 0 || temp_c_x10 >= 120 {
        ColdChainDecision {
            auto_quarantine_stock: true,
            reason: "critical_thermal_excursion_quarantined".to_string(),
        }
    } else {
        ColdChainDecision {
            auto_quarantine_stock: false,
            reason: "warning_brief_door_open".to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        AssetComplianceInput, AssetSafetyStatus, compute_amc_sla_penalty, evaluate_asset_safety,
        evaluate_cold_chain_excursion,
    };
    use chrono::NaiveDate;
    use rust_decimal::Decimal;
    use std::str::FromStr;

    /// Helper to parse decimal literals in BME tests.
    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap_or(Decimal::ZERO)
    }

    #[test]
    fn overdue_aerb_or_iec62353_locks_asset_from_clinical_use() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 10).unwrap_or_default();
        let due_past = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap_or_default();
        let due_future = NaiveDate::from_ymd_opt(2027, 6, 1).unwrap_or_default();
        let locked = evaluate_asset_safety(
            &AssetComplianceInput {
                udi_di: "08901234567890".to_string(),
                iec62353_next_due: due_future,
                aerb_qa_next_due: Some(due_past),
            },
            today,
        );
        assert_eq!(locked, AssetSafetyStatus::OverdueLocked);
    }

    #[test]
    fn amc_sla_penalty_and_cold_chain_quarantine_enforce_safety_bounds() {
        let penalty = compute_amc_sla_penalty(dec("200000"), dec("98"), dec("95"), dec("2"));
        assert_eq!(penalty, dec("12000.00"));

        let ok = evaluate_cold_chain_excursion(45, 0, 20, 80);
        assert!(!ok.auto_quarantine_stock);

        let quarantine = evaluate_cold_chain_excursion(105, 35, 20, 80);
        assert!(quarantine.auto_quarantine_stock);
    }
}
