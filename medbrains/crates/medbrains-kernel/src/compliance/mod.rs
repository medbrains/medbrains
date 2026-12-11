//! Domain-free compliance primitives (MB-76): data classes, tri-state subject
//! grants, retention/legal-hold erasure, trusted time, audit export manifests,
//! and model kill-switch governance.
use chrono::{DateTime, Utc};
use medbrains_core::connectors::PayloadSignature;
use serde::{Deserialize, Serialize};
use std::future::Future;
use uuid::Uuid;
macro_rules! tri_enum {
    ($doc:literal, $name:ident { $($v:ident),+ }) => {
        #[doc = $doc]
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[serde(rename_all = "snake_case")]
        pub enum $name { $($v),+ }
    };
}
tri_enum! { "Sensitivity tier for a field, record, or export payload.", DataClass { Public, Internal, Confidential, Restricted, Regulated } }
tri_enum! { "Tri-state subject-permission outcome; errors stay Unknown.", GrantDecision { Allow, Deny, Unknown } }
tri_enum! { "Fail-closed verdict for whether a record may be erased.", ErasureDecision { AllowErase, BlockedByLegalHold, RetentionActive, Unknown } }
tri_enum! { "Tri-state governance verdict for an automated model.", ModelGovernanceStatus { Enabled, DisabledByKillSwitch, Unknown } }

impl GrantDecision {
    /// Maps a backend result without collapsing errors into `Allow` or `Deny`.
    pub const fn from_result<E>(result: &Result<bool, E>) -> Self {
        match result {
            Ok(true) => Self::Allow,
            Ok(false) => Self::Deny,
            Err(_) => Self::Unknown,
        }
    }
    /// Kleene tri-state conjunction: any `Deny` denies, else any `Unknown` stays `Unknown`.
    #[must_use]
    pub const fn and(self, other: Self) -> Self {
        match (self, other) {
            (Self::Deny, _) | (_, Self::Deny) => Self::Deny,
            (Self::Allow, Self::Allow) => Self::Allow,
            _ => Self::Unknown,
        }
    }
}
/// Asynchronous boundary that evaluates a subject's purpose-scoped grant.
pub trait GrantGate: Sync {
    /// Checks whether `s` holds an active grant for `p` in `t`.
    fn check_grant(&self, t: Uuid, s: Uuid, p: &str) -> impl Future<Output = GrantDecision> + Send;
}
/// Evaluates `g`, failing closed to [`GrantDecision::Unknown`] on missing context.
pub async fn evaluate_grant<G: GrantGate>(g: &G, t: Uuid, s: Uuid, p: &str) -> GrantDecision {
    if t.is_nil() || s.is_nil() || p.trim().is_empty() {
        return GrantDecision::Unknown;
    }
    g.check_grant(t, s, p).await
}
/// Minimum and optional maximum retention bounds for a [`DataClass`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RetentionPolicy {
    pub class: DataClass,
    pub min_retention_days: u32,
    pub max_retention_days: Option<u32>,
}
/// Preservation directive that blocks erasure while active.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LegalHold {
    pub hold_id: Uuid,
    pub reason_code: String,
    pub placed_at: DateTime<Utc>,
    pub released_at: Option<DateTime<Utc>>,
}
/// Health of the trusted wall-clock source backing retention and signature checks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrustedTimeStatus {
    Synced { max_skew_ms: u64 },
    Degraded,
    Unknown,
}
impl TrustedTimeStatus {
    /// Returns `true` when synchronized and within `limit_ms` of reference time.
    pub const fn is_synced_within(self, limit_ms: u64) -> bool {
        matches!(self, Self::Synced { max_skew_ms } if max_skew_ms <= limit_ms)
    }
}
/// Evaluates whether a record created at `created` may be erased at `now`.
pub fn evaluate_erasure(
    created: DateTime<Utc>,
    now: DateTime<Utc>,
    policy: &RetentionPolicy,
    holds: &[LegalHold],
    clock: TrustedTimeStatus,
) -> ErasureDecision {
    if holds.iter().any(|h| h.released_at.is_none_or(|r| now < r)) {
        ErasureDecision::BlockedByLegalHold
    } else if !matches!(clock, TrustedTimeStatus::Synced { .. }) || now < created {
        ErasureDecision::Unknown
    } else if (now - created).num_days() < i64::from(policy.min_retention_days) {
        ErasureDecision::RetentionActive
    } else {
        ErasureDecision::AllowErase
    }
}
/// Signed envelope summarizing a hash-chained range of exported audit entries.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuditExportManifest {
    pub tenant_id: Uuid,
    pub range_start: DateTime<Utc>,
    pub range_end: DateTime<Utc>,
    pub entry_count: u64,
    pub first_chain_hash: String,
    pub last_chain_hash: String,
    pub range_digest_sha256: String,
    pub signature: PayloadSignature,
}
impl AuditExportManifest {
    /// Checks structural invariants required before verifying or accepting an export.
    pub fn is_well_formed(&self) -> bool {
        let ok = |v: &str| !v.trim().is_empty();
        let chain =
            self.entry_count == 0 || (ok(&self.first_chain_hash) && ok(&self.last_chain_hash));
        let s = &self.signature;
        !self.tenant_id.is_nil()
            && self.range_end >= self.range_start
            && chain
            && ok(&self.range_digest_sha256)
            && ok(&s.algorithm)
            && ok(&s.key_id)
            && ok(&s.digest_hex)
    }
    /// Canonical byte payload covered by the detached export signature.
    pub fn canonical_signing_bytes(&self) -> Vec<u8> {
        let (start, end) = (self.range_start.to_rfc3339(), self.range_end.to_rfc3339());
        let (first, last, digest) = (
            &self.first_chain_hash,
            &self.last_chain_hash,
            &self.range_digest_sha256,
        );
        format!(
            "{}|{start}|{end}|{}|{first}|{last}|{digest}",
            self.tenant_id, self.entry_count
        )
        .into_bytes()
    }
}
/// Asynchronous boundary that checks tenant kill-switches for a model identifier.
pub trait ModelGovernanceGate: Sync {
    /// Returns the tri-state governance status of `m` for `t`.
    fn status(&self, t: Uuid, m: &str) -> impl Future<Output = ModelGovernanceStatus> + Send;
}
/// Checks `g`, failing closed to [`ModelGovernanceStatus::Unknown`] on missing context.
pub async fn check_model<G: ModelGovernanceGate>(g: &G, t: Uuid, m: &str) -> ModelGovernanceStatus {
    if t.is_nil() || m.trim().is_empty() {
        return ModelGovernanceStatus::Unknown;
    }
    g.status(t, m).await
}
#[cfg(test)]
mod tests;
