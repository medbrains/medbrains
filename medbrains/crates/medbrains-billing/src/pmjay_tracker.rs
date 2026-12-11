//! Government-scheme pre-auth, query deadline, and STG document readiness engine (`MB-134`).
//!
//! Pure deterministic rules for PM-JAY, CGHS, and state health schemes:
//! - STG document checklist evaluation before discharge
//! - Query deadline sweeps flagging approaching or breached query windows
//! - Minor-unit short-payment variance detection with zero currency or locale literals

use std::collections::HashSet;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Public health scheme identifier for a tracked claim.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SchemeCode {
    Pmjay,
    Cghs,
    StateScheme(String),
}

/// Lifecycle state of a tracked government-scheme pre-auth and claim.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClaimTrackState {
    PreAuthPending,
    PreAuthApproved,
    QueryRaised,
    ClaimSubmitted,
    Paid,
    ShortPaid,
    Denied,
}

/// Required or optional STG document for a scheme package.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PackageDocumentRequirement {
    pub doc_code: String,
    pub label: String,
    pub mandatory: bool,
}

/// Result of checking attached documents against a package's STG checklist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StgReadiness {
    pub ready_for_discharge: bool,
    pub missing_mandatory: Vec<PackageDocumentRequirement>,
    pub missing_optional: Vec<PackageDocumentRequirement>,
}

/// Minimal claim query record scanned by `sweep_query_deadlines`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClaimQueryRecord {
    pub claim_id: String,
    pub scheme: SchemeCode,
    pub state: ClaimTrackState,
    pub query_deadline: Option<DateTime<Utc>>,
}

/// Urgency tier for an open payer query deadline.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QueryDeadlineUrgency {
    Approaching,
    Breached,
}

/// Alert emitted when an open payer query is nearing or past its deadline.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QueryDeadlineAlert {
    pub claim_id: String,
    pub scheme: SchemeCode,
    pub deadline: DateTime<Utc>,
    pub hours_remaining: i64,
    pub urgency: QueryDeadlineUrgency,
}

/// Short-payment variance computed strictly in integer minor units.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShortPaymentVariance {
    pub approved_minor: i64,
    pub paid_minor: i64,
    pub shortfall_minor: i64,
    /// Shortfall ratio in basis points (`0..=10_000`, where `100` = 1%).
    pub shortfall_bps: u32,
}

/// Normalises a document code for case-insensitive, whitespace-safe matching.
fn normalize_doc_code(code: &str) -> String {
    code.trim().to_ascii_uppercase()
}

/// Evaluates whether all mandatory STG documents are attached before discharge.
pub fn evaluate_stg_readiness(
    required: &[PackageDocumentRequirement],
    attached: &[String],
) -> StgReadiness {
    let present: HashSet<String> = attached
        .iter()
        .map(|code| normalize_doc_code(code))
        .filter(|code| !code.is_empty())
        .collect();
    let mut missing_mandatory = Vec::new();
    let mut missing_optional = Vec::new();
    for req in required {
        if present.contains(&normalize_doc_code(&req.doc_code)) {
            continue;
        }
        if req.mandatory {
            missing_mandatory.push(req.clone());
        } else {
            missing_optional.push(req.clone());
        }
    }
    StgReadiness {
        ready_for_discharge: missing_mandatory.is_empty(),
        missing_mandatory,
        missing_optional,
    }
}

/// Sweeps tracked claims and returns alerts for open queries within `warn_hours` or breached.
pub fn sweep_query_deadlines(
    records: &[ClaimQueryRecord],
    now: DateTime<Utc>,
    warn_hours: i64,
) -> Vec<QueryDeadlineAlert> {
    let warn_secs = warn_hours.max(0).saturating_mul(3_600);
    let mut alerts = Vec::new();
    for rec in records {
        if rec.state != ClaimTrackState::QueryRaised {
            continue;
        }
        let Some(deadline) = rec.query_deadline else {
            continue;
        };
        let remaining_secs = (deadline - now).num_seconds();
        let urgency = if remaining_secs <= 0 {
            QueryDeadlineUrgency::Breached
        } else if remaining_secs <= warn_secs {
            QueryDeadlineUrgency::Approaching
        } else {
            continue;
        };
        alerts.push(QueryDeadlineAlert {
            claim_id: rec.claim_id.clone(),
            scheme: rec.scheme.clone(),
            deadline,
            hours_remaining: remaining_secs.div_euclid(3_600),
            urgency,
        });
    }
    alerts.sort_by_key(|a| a.deadline);
    alerts
}

/// Detects short-payment above `tolerance_minor` using pure integer minor-unit arithmetic.
pub fn detect_short_payment(
    approved_minor: i64,
    paid_minor: i64,
    tolerance_minor: i64,
) -> Option<ShortPaymentVariance> {
    if approved_minor <= 0 {
        return None;
    }
    let paid = paid_minor.max(0);
    let shortfall_minor = approved_minor.saturating_sub(paid);
    if shortfall_minor <= tolerance_minor.max(0) {
        return None;
    }
    let bps_i128 = (i128::from(shortfall_minor) * 10_000) / i128::from(approved_minor);
    let shortfall_bps = u32::try_from(bps_i128).unwrap_or(10_000);
    Some(ShortPaymentVariance {
        approved_minor,
        paid_minor: paid,
        shortfall_minor,
        shortfall_bps,
    })
}

#[cfg(test)]
#[path = "pmjay_tracker_tests.rs"]
mod tests;
