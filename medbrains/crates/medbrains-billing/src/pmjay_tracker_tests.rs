#![cfg(test)]

use chrono::{DateTime, Utc};

use super::{
    ClaimQueryRecord, ClaimTrackState, PackageDocumentRequirement, QueryDeadlineUrgency,
    SchemeCode, ShortPaymentVariance, detect_short_payment, evaluate_stg_readiness,
    sweep_query_deadlines,
};

/// Builds a deterministic UTC timestamp from whole hours after the Unix epoch.
fn utc_at_hour(hours: i64) -> DateTime<Utc> {
    DateTime::from_timestamp(hours * 3_600, 0).unwrap_or(DateTime::UNIX_EPOCH)
}

/// Builds a package document requirement fixture for STG readiness tests.
fn doc_req(code: &str, label: &str, mandatory: bool) -> PackageDocumentRequirement {
    PackageDocumentRequirement {
        doc_code: code.to_owned(),
        label: label.to_owned(),
        mandatory,
    }
}

/// Builds a tracked claim query fixture for deadline sweep tests.
fn query_rec(id: &str, scheme: SchemeCode, state: ClaimTrackState, hr: i64) -> ClaimQueryRecord {
    ClaimQueryRecord {
        claim_id: id.to_owned(),
        scheme,
        state,
        query_deadline: Some(utc_at_hour(hr)),
    }
}

/// Flags missing mandatory STG documents while separating optional gaps.
#[test]
fn stg_readiness_lists_exact_missing_mandatory_docs() {
    let required = vec![
        doc_req("OT_NOTES", "Operative notes", true),
        doc_req("IMPLANT_STICKER", "Implant barcode sticker", true),
        doc_req("PRE_OP_PHOTO", "Pre-op clinical photo", false),
    ];
    let res = evaluate_stg_readiness(&required, &[" ot_notes ".to_owned()]);
    assert!(!res.ready_for_discharge);
    assert_eq!(res.missing_mandatory.len(), 1);
    assert_eq!(res.missing_mandatory[0].doc_code, "IMPLANT_STICKER");
    assert_eq!(res.missing_optional.len(), 1);
    assert_eq!(res.missing_optional[0].doc_code, "PRE_OP_PHOTO");

    let ready = evaluate_stg_readiness(
        &required,
        &["OT_NOTES".to_owned(), "IMPLANT_STICKER".to_owned()],
    );
    assert!(ready.ready_for_discharge);
    assert!(ready.missing_mandatory.is_empty());
}

/// Sweeps only open queries within the warning window or breached, sorted earliest first.
#[test]
fn sweep_query_deadlines_flags_breached_and_approaching_only() {
    let now = utc_at_hour(1_000);
    let records = vec![
        query_rec(
            "CLM-APPROACH",
            SchemeCode::Pmjay,
            ClaimTrackState::QueryRaised,
            1_012,
        ),
        query_rec(
            "CLM-BREACH",
            SchemeCode::StateScheme("MJPJAY".to_owned()),
            ClaimTrackState::QueryRaised,
            997,
        ),
        query_rec(
            "CLM-SAFE",
            SchemeCode::Cghs,
            ClaimTrackState::QueryRaised,
            1_048,
        ),
        query_rec("CLM-PAID", SchemeCode::Pmjay, ClaimTrackState::Paid, 995),
    ];

    let alerts = sweep_query_deadlines(&records, now, 24);
    assert_eq!(alerts.len(), 2);
    assert_eq!(alerts[0].claim_id, "CLM-BREACH");
    assert_eq!(alerts[0].urgency, QueryDeadlineUrgency::Breached);
    assert_eq!(alerts[0].hours_remaining, -3);
    assert_eq!(alerts[1].claim_id, "CLM-APPROACH");
    assert_eq!(alerts[1].urgency, QueryDeadlineUrgency::Approaching);
    assert_eq!(alerts[1].hours_remaining, 12);

    let sub_hour = ClaimQueryRecord {
        claim_id: "CLM-SUBHOUR".to_owned(),
        scheme: SchemeCode::Pmjay,
        state: ClaimTrackState::QueryRaised,
        query_deadline: Some(now - chrono::Duration::minutes(30)),
    };
    let sub_alerts = sweep_query_deadlines(&[sub_hour], now, 24);
    assert_eq!(sub_alerts[0].urgency, QueryDeadlineUrgency::Breached);
    assert_eq!(sub_alerts[0].hours_remaining, -1);
}

/// Detects short payments only when shortfall exceeds integer minor-unit tolerance.
#[test]
fn detect_short_payment_uses_integer_minor_units_and_tolerance() {
    assert_eq!(detect_short_payment(500_000, 499_500, 500), None);
    assert_eq!(detect_short_payment(500_000, 510_000, 0), None);
    assert_eq!(detect_short_payment(0, 0, 0), None);
    assert_eq!(
        detect_short_payment(500_000, 425_000, 500),
        Some(ShortPaymentVariance {
            approved_minor: 500_000,
            paid_minor: 425_000,
            shortfall_minor: 75_000,
            shortfall_bps: 1_500,
        })
    );
}
