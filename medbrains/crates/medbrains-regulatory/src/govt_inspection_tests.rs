#![cfg(test)]

use chrono::NaiveDate;

use crate::govt_submissions::{
    GovtPortal, ReceiptMeta, SubmissionRecord, SubmissionSlaStatus, due_date, evaluate_status,
    overdue_alerts,
};
use crate::inspection_pack::{
    AuditChainStatus, OsSecurityPosture, build_inspection_pack, summarize_money_at_risk,
};

/// Builds a test `NaiveDate`.
fn d(y: i32, m: u32, day: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, day).unwrap_or(NaiveDate::MIN)
}

#[test]
fn govt_due_dates_sla_and_overdue_sorting() {
    assert_eq!(due_date(GovtPortal::Ihip, d(2026, 5, 10)), d(2026, 5, 11));
    assert_eq!(
        due_date(GovtPortal::Nikshay, d(2026, 5, 10)),
        d(2026, 5, 13)
    );
    assert_eq!(
        due_date(GovtPortal::CrsBirthDeath, d(2026, 5, 1)),
        d(2026, 5, 22)
    );
    assert_eq!(
        due_date(GovtPortal::PcpndtFormF, d(2026, 12, 31)),
        d(2027, 1, 5)
    );
    assert_eq!(
        due_date(GovtPortal::HmisMonthly, d(2026, 4, 30)),
        d(2026, 5, 5)
    );

    let rec = |id: &str, portal, period_end, rcpt: Option<&str>| SubmissionRecord {
        id: id.into(),
        portal,
        period_end,
        receipt: rcpt.map(|n| ReceiptMeta {
            receipt_number: n.into(),
            submitted_on: d(2026, 5, 12),
            submitted_by: "op".into(),
        }),
    };
    let nk = rec("s1", GovtPortal::Nikshay, d(2026, 5, 10), None);
    assert_eq!(
        evaluate_status(&nk, d(2026, 5, 11)),
        SubmissionSlaStatus::OnTrack
    );
    assert_eq!(
        evaluate_status(&nk, d(2026, 5, 12)),
        SubmissionSlaStatus::DueSoon
    );
    assert_eq!(
        evaluate_status(&nk, d(2026, 5, 14)),
        SubmissionSlaStatus::Overdue
    );
    assert_eq!(
        evaluate_status(
            &rec("s2", GovtPortal::Nikshay, d(2026, 5, 10), Some("  ")),
            d(2026, 5, 14)
        ),
        SubmissionSlaStatus::Overdue
    );
    assert_eq!(
        evaluate_status(
            &rec("s3", GovtPortal::Nikshay, d(2026, 5, 10), Some("NK-99")),
            d(2026, 5, 20)
        ),
        SubmissionSlaStatus::Submitted
    );

    let recs = vec![
        rec("b", GovtPortal::HmisMonthly, d(2026, 4, 30), None),
        rec("a", GovtPortal::Ihip, d(2026, 5, 1), None),
        rec("c", GovtPortal::PcpndtFormF, d(2026, 4, 30), None),
    ];
    let alerts = overdue_alerts(&recs, d(2026, 5, 10));
    assert_eq!(
        (alerts.len(), alerts[0].id.as_str(), alerts[0].days_overdue),
        (3, "a", 8)
    );
    assert_eq!(
        (alerts[1].portal, alerts[2].portal),
        (GovtPortal::PcpndtFormF, GovtPortal::HmisMonthly)
    );
}

#[test]
fn inspection_pack_and_money_at_risk() {
    let ok = OsSecurityPosture {
        tls_enforced: true,
        encryption_at_rest: true,
        rls_enforced: true,
        critical_cves: 0,
    };
    let sub = vec![SubmissionRecord {
        id: "r1".into(),
        portal: GovtPortal::Ihip,
        period_end: d(2026, 5, 9),
        receipt: Some(ReceiptMeta {
            receipt_number: "IHIP-1".into(),
            submitted_on: d(2026, 5, 10),
            submitted_by: "qa".into(),
        }),
    }];
    let ready = build_inspection_pack(
        "City General",
        d(2026, 5, 10),
        92,
        AuditChainStatus::Verified {
            verified_events: 420,
        },
        ok,
        &sub,
        &[("AERB", d(2026, 5, 25))],
    );
    assert!(
        ready.inspector_ready
            && ready.security_ok
            && ready.submitted_count == 1
            && ready.pending_licence_renewals == ["AERB"]
    );

    let bad = build_inspection_pack(
        "City General",
        d(2026, 5, 10),
        95,
        AuditChainStatus::Broken {
            first_mismatch_seq: 17,
        },
        OsSecurityPosture {
            critical_cves: 1,
            ..ok
        },
        &[],
        &[("Fire", d(2026, 5, 1))],
    );
    assert!(!bad.inspector_ready && !bad.security_ok);

    let risk = summarize_money_at_risk("INR", 500_000, 1_200_000, -50, [100_000, 200_000, 300_000]);
    assert_eq!(
        (
            risk.expiring_pharmacy_minor,
            risk.aged_ar_total_minor,
            risk.total_exposure_minor,
            risk.top_risk_driver
        ),
        (0, 600_000, 2_300_000, "tpa_sla_expiring")
    );
    assert_eq!(
        summarize_money_at_risk("USD", 0, 0, 0, [0, 0, 0]).top_risk_driver,
        "none"
    );
}
