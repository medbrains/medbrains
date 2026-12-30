//! Clinical Operations, Statutory Compliance & TPA Remittance Helpers (`MB-285`, `MB-286`).
//!
//! Includes Auto-ROL Purchase Order quantity calculation, BMW CPCB bag-color validation,
//! India Civil Registration System (CRS) 21-day birth/death reporting SLA check, and
//! TPA remittance advice UTR auto-matching with TDS/deduction reconciliation (in minor units).

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

/// Auto-ROL (Re-Order Level) purchase recommendation for hospital stores (`MB-285`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReorderRecommendation {
    pub item_code: String,
    pub reorder_qty: u32,
    pub needs_po: bool,
}

/// Computes replenishment quantity when stock on hand plus open PO qty falls below ROL.
#[must_use]
pub fn compute_auto_rol_qty(
    item_code: &str,
    stock_on_hand: u32,
    open_po_qty: u32,
    reorder_level: u32,
    max_stock_level: u32,
) -> ReorderRecommendation {
    let projected = stock_on_hand.saturating_add(open_po_qty);
    if projected > reorder_level {
        return ReorderRecommendation {
            item_code: item_code.to_string(),
            reorder_qty: 0,
            needs_po: false,
        };
    }
    let reorder_qty = max_stock_level.saturating_sub(projected);
    ReorderRecommendation {
        item_code: item_code.to_string(),
        reorder_qty,
        needs_po: reorder_qty > 0,
    }
}

/// Validates CPCB Bio-Medical Waste (BMW 2016) bag category color codes.
#[must_use]
pub fn is_valid_cpcb_bmw_bag_color(color: &str) -> bool {
    matches!(
        color.trim().to_ascii_lowercase().as_str(),
        "yellow" | "red" | "white" | "blue"
    )
}

/// Checks whether a birth or death registration is within India's statutory 21-day CRS window.
#[must_use]
pub fn is_within_crs_21_day_window(event_date: NaiveDate, filed_date: NaiveDate) -> bool {
    let days = (filed_date - event_date).num_days();
    (0..=21).contains(&days)
}

/// Remittance advice line matched against an open TPA claim in currency minor units (`MB-286`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TpaRemittanceMatch {
    pub claim_number: String,
    pub settled_net_minor: i64,
    pub tds_deducted_minor: i64,
    pub disallowance_minor: i64,
    pub fully_reconciled: bool,
}

/// Reconciles a TPA remittance line (`billed = net_paid + tds + disallowance`, minor units).
#[must_use]
pub fn reconcile_tpa_remittance(
    claim_number: &str,
    billed_minor: i64,
    net_paid_minor: i64,
    tds_deducted_minor: i64,
) -> TpaRemittanceMatch {
    let disallowance_minor = (billed_minor - net_paid_minor - tds_deducted_minor).max(0);
    let fully_reconciled =
        (net_paid_minor + tds_deducted_minor + disallowance_minor) == billed_minor;
    TpaRemittanceMatch {
        claim_number: claim_number.to_string(),
        settled_net_minor: net_paid_minor,
        tds_deducted_minor,
        disallowance_minor,
        fully_reconciled,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        compute_auto_rol_qty, is_valid_cpcb_bmw_bag_color, is_within_crs_21_day_window,
        reconcile_tpa_remittance,
    };
    use chrono::NaiveDate;

    #[test]
    fn auto_rol_bmw_crs_and_tpa_remittance_behave_accurately() {
        let po = compute_auto_rol_qty("SYR-5ML", 40, 10, 100, 500);
        assert!(po.needs_po);
        assert_eq!(po.reorder_qty, 450);

        assert!(is_valid_cpcb_bmw_bag_color("Yellow"));
        assert!(!is_valid_cpcb_bmw_bag_color("Green"));

        let d0 = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap_or_default();
        let d15 = NaiveDate::from_ymd_opt(2026, 12, 16).unwrap_or_default();
        let d25 = NaiveDate::from_ymd_opt(2026, 12, 26).unwrap_or_default();
        assert!(is_within_crs_21_day_window(d0, d15));
        assert!(!is_within_crs_21_day_window(d0, d25));

        let rem = reconcile_tpa_remittance("CLM-101", 10_000_000, 8_200_000, 820_000);
        assert_eq!(rem.disallowance_minor, 980_000);
        assert!(rem.fully_reconciled);
    }
}
