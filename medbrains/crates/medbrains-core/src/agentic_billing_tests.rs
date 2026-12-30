#![cfg(test)]

use crate::agentic_billing::{
    CashierSettlementStatus as S, CashierTenderSplit as T, ChargeDepartment as Dept,
    DEPOSIT_ALERT_THRESHOLD_PCT, MAX_UNBILLED_LINES, RunningBillAlert as A,
    UnbilledChargeLine as Line, evaluate_ipd_running_bill, reconcile_unified_cashier,
};

/// Builds a single unbilled charge line for test fixtures.
const fn line(department: Dept, amount_minor: u64, covered_by_payer: bool) -> Line {
    Line {
        department,
        amount_minor,
        covered_by_payer,
    }
}

/// Verifies multi-department cart reconciliation with exact split tender and payer cap.
#[test]
fn unified_cashier_reconciles_multi_department_split_tender_and_change() {
    let lines = [
        line(Dept::Opd, 50_000, false),
        line(Dept::Lab, 120_000, true),
        line(Dept::Pharmacy, 30_000, false),
    ];
    let tender = T {
        cash_minor: 50_000,
        digital_minor: 50_000,
        card_minor: 0,
        deposit_applied_minor: 20_000,
        payer_approved_minor: 80_000,
    };
    let res = reconcile_unified_cashier(&lines, tender, 50_000);
    assert_eq!(res.status, S::SettledExact);
    assert_eq!(
        (
            res.gross_minor,
            res.payer_covered_minor,
            res.patient_payable_minor
        ),
        (200_000, 80_000, 120_000)
    );
    assert_eq!((res.balance_due_minor, res.change_due_minor), (0, 0));

    let over = T {
        cash_minor: 130_000,
        ..T::default()
    };
    let over_res = reconcile_unified_cashier(&lines, over, 0);
    assert_eq!(
        (over_res.status, over_res.balance_due_minor),
        (S::UnderpaidBalanceDue, 70_000)
    );

    let change_res = reconcile_unified_cashier(
        &[line(Dept::Opd, 50_000, false)],
        T {
            cash_minor: 60_000,
            ..T::default()
        },
        0,
    );
    assert_eq!(
        (change_res.status, change_res.change_due_minor),
        (S::OverpaidChangeDue, 10_000)
    );
}

/// Verifies patient deposit overdraft is hard-blocked and cart lines honor Power-of-Ten bound.
#[test]
fn unified_cashier_blocks_deposit_overdraft_and_caps_lines() {
    let blocked = reconcile_unified_cashier(
        &[line(Dept::Lab, 40_000, false)],
        T {
            deposit_applied_minor: 30_000,
            ..T::default()
        },
        10_000,
    );
    assert_eq!(
        (blocked.status, blocked.balance_due_minor),
        (S::DepositOverdraftBlocked, 40_000)
    );

    let many: Vec<_> = (0..(MAX_UNBILLED_LINES + 10))
        .map(|_| line(Dept::Consumable, 100, false))
        .collect();
    let capped = reconcile_unified_cashier(&many, T::default(), 0);
    assert_eq!(
        (capped.line_count, capped.gross_minor),
        (MAX_UNBILLED_LINES, (MAX_UNBILLED_LINES as u64) * 100)
    );
}

/// Verifies IPD running-bill coverage alerts at 0%, <80%, >=80%, >100%, and leakage flagging.
#[test]
fn ipd_running_bill_alerts_on_coverage_thresholds_and_unbilled_leakage() {
    let ok = evaluate_ipd_running_bill(79_000, 50_000, 50_000, 0);
    assert_eq!(
        (
            ok.alert,
            ok.utilization_pct,
            ok.net_exposure_minor,
            ok.leakage_review_required
        ),
        (A::Healthy, 79, 0, false)
    );

    let warn = evaluate_ipd_running_bill(80_000, 50_000, 50_000, 2);
    assert_eq!(
        (
            warn.alert,
            warn.utilization_pct,
            warn.leakage_review_required
        ),
        (A::ApproachingLimit, DEPOSIT_ALERT_THRESHOLD_PCT, true)
    );

    let over = evaluate_ipd_running_bill(125_000, 50_000, 50_000, 1);
    assert_eq!(
        (
            over.alert,
            over.net_exposure_minor,
            over.leakage_review_required
        ),
        (A::ExceededCoverage, 25_000, true)
    );

    let zero_cov = evaluate_ipd_running_bill(10_000, 0, 0, 0);
    assert_eq!(
        (
            zero_cov.alert,
            zero_cov.utilization_pct,
            zero_cov.net_exposure_minor
        ),
        (A::ExceededCoverage, 100, 10_000)
    );

    let empty = evaluate_ipd_running_bill(0, 0, 0, 0);
    assert_eq!((empty.alert, empty.utilization_pct), (A::Healthy, 0));
}
