//! Statutory Indian government reporting tracker (IHIP, Ni-kshay, CRS, PCPNDT Form F, HMIS).

use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum GovtPortal {
    Ihip,
    Nikshay,
    CrsBirthDeath,
    PcpndtFormF,
    HmisMonthly,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SubmissionSlaStatus {
    OnTrack,
    DueSoon,
    Overdue,
    Submitted,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReceiptMeta {
    pub receipt_number: String,
    pub submitted_on: NaiveDate,
    pub submitted_by: String,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SubmissionRecord {
    pub id: String,
    pub portal: GovtPortal,
    pub period_end: NaiveDate,
    pub receipt: Option<ReceiptMeta>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OverdueAlert {
    pub id: String,
    pub portal: GovtPortal,
    pub due_on: NaiveDate,
    pub days_overdue: i64,
}

/// Calculates the statutory due date for `portal` from `period_end`.
pub fn due_date(portal: GovtPortal, period_end: NaiveDate) -> NaiveDate {
    let next_m5 = |d: NaiveDate| {
        let (y, m) = if d.month() == 12 {
            (d.year() + 1, 1)
        } else {
            (d.year(), d.month() + 1)
        };
        NaiveDate::from_ymd_opt(y, m, 5).unwrap_or(d)
    };
    match portal {
        GovtPortal::Ihip => period_end + Duration::days(1),
        GovtPortal::Nikshay => period_end + Duration::days(3),
        GovtPortal::CrsBirthDeath => period_end + Duration::days(21),
        GovtPortal::PcpndtFormF | GovtPortal::HmisMonthly => next_m5(period_end),
    }
}

/// Evaluates SLA status fail-closed; blank receipt numbers do not count as submitted.
pub fn evaluate_status(rec: &SubmissionRecord, as_of: NaiveDate) -> SubmissionSlaStatus {
    if rec
        .receipt
        .as_ref()
        .is_some_and(|r| !r.receipt_number.trim().is_empty())
    {
        return SubmissionSlaStatus::Submitted;
    }
    let rem = (due_date(rec.portal, rec.period_end) - as_of).num_days();
    let win = match rec.portal {
        GovtPortal::Ihip => 0,
        GovtPortal::Nikshay => 1,
        GovtPortal::CrsBirthDeath | GovtPortal::PcpndtFormF | GovtPortal::HmisMonthly => 3,
    };
    match rem {
        d if d < 0 => SubmissionSlaStatus::Overdue,
        d if d <= win => SubmissionSlaStatus::DueSoon,
        _ => SubmissionSlaStatus::OnTrack,
    }
}

/// Returns overdue alerts sorted deterministically: most overdue first, then portal and ID.
pub fn overdue_alerts(records: &[SubmissionRecord], as_of: NaiveDate) -> Vec<OverdueAlert> {
    let mut out = Vec::new();
    for r in records {
        if evaluate_status(r, as_of) == SubmissionSlaStatus::Overdue {
            let due_on = due_date(r.portal, r.period_end);
            let days_overdue = (as_of - due_on).num_days();
            out.push(OverdueAlert {
                id: r.id.clone(),
                portal: r.portal,
                due_on,
                days_overdue,
            });
        }
    }
    out.sort_by_key(|a| (Reverse(a.days_overdue), a.portal, a.id.clone()));
    out
}
