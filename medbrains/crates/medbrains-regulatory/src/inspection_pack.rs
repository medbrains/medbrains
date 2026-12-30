//! Inspector-ready compliance evidence pack and owner money-at-risk summary (minor currency units).

use crate::govt_submissions::{
    SubmissionRecord, SubmissionSlaStatus, evaluate_status, overdue_alerts,
};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuditChainStatus {
    Verified { verified_events: u64 },
    Broken { first_mismatch_seq: u64 },
    Unchecked,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct OsSecurityPosture {
    pub tls_enforced: bool,
    pub encryption_at_rest: bool,
    pub rls_enforced: bool,
    pub critical_cves: u32,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ComplianceEvidencePack {
    pub facility_name: String,
    pub generated_on: NaiveDate,
    pub nabh_score_pct: u8,
    pub audit_chain: AuditChainStatus,
    pub security_ok: bool,
    pub submitted_count: usize,
    pub overdue_submissions: usize,
    pub pending_licence_renewals: Vec<String>,
    pub inspector_ready: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MoneyAtRiskSummary {
    pub currency_code: String,
    pub unbilled_ipd_minor: i64,
    pub tpa_sla_expiring_minor: i64,
    pub expiring_pharmacy_minor: i64,
    pub aged_ar_total_minor: i64,
    pub total_exposure_minor: i64,
    pub top_risk_driver: &'static str,
}

/// Builds an inspector-ready evidence pack using fail-closed readiness criteria.
pub fn build_inspection_pack(
    facility: &str,
    as_of: NaiveDate,
    nabh_score_pct: u8,
    audit_chain: AuditChainStatus,
    s: OsSecurityPosture,
    subs: &[SubmissionRecord],
    lics: &[(&str, NaiveDate)],
) -> ComplianceEvidencePack {
    let sec_ok = s.tls_enforced && s.encryption_at_rest && s.rls_enforced && s.critical_cves == 0;
    let sub_ok =
        |r: &&SubmissionRecord| evaluate_status(r, as_of) == SubmissionSlaStatus::Submitted;
    let submitted_count = subs.iter().filter(sub_ok).count();
    let overdue_submissions = overdue_alerts(subs, as_of).len();
    let mut ren: Vec<_> = lics
        .iter()
        .copied()
        .filter(|(_, e)| (*e - as_of).num_days() <= 30)
        .collect();
    ren.sort_by_key(|&(n, e)| (e, n));
    let expired = ren.iter().any(|(_, e)| *e < as_of);
    let chain_ok = matches!(audit_chain, AuditChainStatus::Verified { .. });
    let ready = nabh_score_pct >= 80 && chain_ok && sec_ok && overdue_submissions == 0 && !expired;
    let pending_licence_renewals = ren.into_iter().map(|(n, _)| n.to_owned()).collect();
    ComplianceEvidencePack {
        facility_name: facility.to_owned(),
        generated_on: as_of,
        nabh_score_pct: nabh_score_pct.min(100),
        audit_chain,
        security_ok: sec_ok,
        submitted_count,
        overdue_submissions,
        pending_licence_renewals,
        inspector_ready: ready,
    }
}

/// Aggregates owner money-at-risk exposure safely in minor units (`aged_ar`: `[31-60d, 61-90d, 90+d]`).
pub fn summarize_money_at_risk(
    currency: &str,
    unbilled: i64,
    tpa_sla: i64,
    pharmacy: i64,
    aged_ar: [i64; 3],
) -> MoneyAtRiskSummary {
    let (u, t, p) = (unbilled.max(0), tpa_sla.max(0), pharmacy.max(0));
    let aged = aged_ar
        .into_iter()
        .fold(0_i64, |a, v| a.saturating_add(v.max(0)));
    let total = u.saturating_add(t).saturating_add(p).saturating_add(aged);
    let rows = [
        ("unbilled_ipd", u),
        ("tpa_sla_expiring", t),
        ("expiring_pharmacy", p),
        ("aged_ar", aged),
    ];
    let top = rows
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0)));
    let top_risk_driver = top.filter(|(_, v)| *v > 0).map_or("none", |(k, _)| k);
    MoneyAtRiskSummary {
        currency_code: currency.to_owned(),
        unbilled_ipd_minor: u,
        tpa_sla_expiring_minor: t,
        expiring_pharmacy_minor: p,
        aged_ar_total_minor: aged,
        total_exposure_minor: total,
        top_risk_driver,
    }
}
