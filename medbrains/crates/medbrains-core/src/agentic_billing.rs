//! Deterministic unified cashier split-tender settlement and IPD running-bill leakage guard.
//!
//! All monetary amounts use exact integer minor currency units (zero floating-point drift).

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

/// Maximum unbilled department lines reconciled in one cashier checkout (Power-of-Ten bound).
pub const MAX_UNBILLED_LINES: usize = 256;
/// Coverage utilization threshold (%) that triggers an interim deposit top-up alert.
pub const DEPOSIT_ALERT_THRESHOLD_PCT: u64 = 80;

/// Clinical or ancillary department originating an unbilled patient charge.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ChargeDepartment {
    Opd,
    Lab,
    Radiology,
    Pharmacy,
    Procedure,
    BedNursing,
    Consumable,
}

/// One open charge line pulled into the unified cashier cart.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnbilledChargeLine {
    pub department: ChargeDepartment,
    pub amount_minor: u64,
    pub covered_by_payer: bool,
}

/// Split payment tender offered at the cashier counter in minor currency units.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct CashierTenderSplit {
    pub cash_minor: u64,
    pub digital_minor: u64,
    pub card_minor: u64,
    pub deposit_applied_minor: u64,
    pub payer_approved_minor: u64,
}

impl CashierTenderSplit {
    /// Returns the total patient-side tender (cash + digital + card + applied deposit).
    pub const fn patient_tender_minor(self) -> u64 {
        self.cash_minor
            .saturating_add(self.digital_minor)
            .saturating_add(self.card_minor)
            .saturating_add(self.deposit_applied_minor)
    }
}

/// Deterministic checkout reconciliation status for the unified cashier desk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CashierSettlementStatus {
    DepositOverdraftBlocked,
    SettledExact,
    OverpaidChangeDue,
    UnderpaidBalanceDue,
}

/// Complete reconciliation summary returned by [`reconcile_unified_cashier`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnifiedCashierSettlement {
    pub status: CashierSettlementStatus,
    pub line_count: usize,
    pub gross_minor: u64,
    pub payer_covered_minor: u64,
    pub patient_payable_minor: u64,
    pub total_paid_minor: u64,
    pub balance_due_minor: u64,
    pub change_due_minor: u64,
}

/// Reconciles all unbilled department charges against split tenders and patient deposit balance.
pub fn reconcile_unified_cashier(
    lines: &[UnbilledChargeLine],
    tender: CashierTenderSplit,
    available_deposit_minor: u64,
) -> UnifiedCashierSettlement {
    let capped = &lines[..lines.len().min(MAX_UNBILLED_LINES)];
    let (mut gross, mut payer_cov) = (0u64, 0u64);
    for line in capped {
        gross = gross.saturating_add(line.amount_minor);
        if line.covered_by_payer {
            payer_cov = payer_cov.saturating_add(line.amount_minor);
        }
    }
    let effective_payer = payer_cov.min(tender.payer_approved_minor);
    let patient_payable = gross.saturating_sub(effective_payer);
    let paid = tender.patient_tender_minor();

    if tender.deposit_applied_minor > available_deposit_minor {
        return UnifiedCashierSettlement {
            status: CashierSettlementStatus::DepositOverdraftBlocked,
            line_count: capped.len(),
            gross_minor: gross,
            payer_covered_minor: effective_payer,
            patient_payable_minor: patient_payable,
            total_paid_minor: paid,
            balance_due_minor: patient_payable,
            change_due_minor: 0,
        };
    }

    let (status, balance, change) = match paid.cmp(&patient_payable) {
        Ordering::Equal => (CashierSettlementStatus::SettledExact, 0, 0),
        Ordering::Greater => (
            CashierSettlementStatus::OverpaidChangeDue,
            0,
            paid - patient_payable,
        ),
        Ordering::Less => (
            CashierSettlementStatus::UnderpaidBalanceDue,
            patient_payable - paid,
            0,
        ),
    };
    UnifiedCashierSettlement {
        status,
        line_count: capped.len(),
        gross_minor: gross,
        payer_covered_minor: effective_payer,
        patient_payable_minor: patient_payable,
        total_paid_minor: paid,
        balance_due_minor: balance,
        change_due_minor: change,
    }
}

/// Coverage warning tier for an active inpatient running bill.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RunningBillAlert {
    Healthy,
    ApproachingLimit,
    ExceededCoverage,
}

/// Real-time IPD running-bill coverage and pre-discharge leakage assessment.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct IpdRunningBillHealth {
    pub alert: RunningBillAlert,
    pub total_coverage_minor: u64,
    pub net_exposure_minor: u64,
    pub utilization_pct: u64,
    pub unbilled_clinical_events: u32,
    pub leakage_review_required: bool,
}

/// Evaluates inpatient running-bill deposit/pre-auth coverage and unbilled event leakage.
pub const fn evaluate_ipd_running_bill(
    running_bill_minor: u64,
    deposit_minor: u64,
    payer_preauth_minor: u64,
    unbilled_clinical_events: u32,
) -> IpdRunningBillHealth {
    let coverage = deposit_minor.saturating_add(payer_preauth_minor);
    let exposure = running_bill_minor.saturating_sub(coverage);
    let fallback_pct = if running_bill_minor == 0 { 0 } else { 100 };
    let utilization = match running_bill_minor.saturating_mul(100).checked_div(coverage) {
        Some(pct) => pct,
        None => fallback_pct,
    };
    let alert = if running_bill_minor > coverage || (coverage == 0 && running_bill_minor > 0) {
        RunningBillAlert::ExceededCoverage
    } else if utilization >= DEPOSIT_ALERT_THRESHOLD_PCT {
        RunningBillAlert::ApproachingLimit
    } else {
        RunningBillAlert::Healthy
    };
    IpdRunningBillHealth {
        alert,
        total_coverage_minor: coverage,
        net_exposure_minor: exposure,
        utilization_pct: utilization,
        unbilled_clinical_events,
        leakage_review_required: unbilled_clinical_events > 0,
    }
}
