#![cfg(test)]
use chrono::{Duration, Utc};
use medbrains_core::connectors::PayloadSignature;
use uuid::Uuid;

use super::{
    AuditExportManifest, DataClass as D, ErasureDecision as E, GrantDecision as G, GrantGate,
    LegalHold, ModelGovernanceGate, ModelGovernanceStatus as M, RetentionPolicy,
    TrustedTimeStatus as T, check_model, evaluate_erasure, evaluate_grant,
};

struct Stub(G, M);
impl GrantGate for Stub {
    /// Returns the configured tri-state grant decision.
    async fn check_grant(&self, _: Uuid, _: Uuid, _: &str) -> G {
        self.0
    }
}
impl ModelGovernanceGate for Stub {
    /// Returns the configured model governance status.
    async fn status(&self, _: Uuid, _: &str) -> M {
        self.1
    }
}

#[tokio::test]
async fn tri_state_gates_and_classifications_hold() {
    assert!(D::Public < D::Internal && D::Internal < D::Confidential);
    assert!(D::Confidential < D::Restricted && D::Restricted < D::Regulated);
    let synced = T::Synced { max_skew_ms: 50 };
    assert!(synced.is_synced_within(50) && !synced.is_synced_within(10));
    assert!(!T::Degraded.is_synced_within(50) && !T::Unknown.is_synced_within(50));
    assert!(
        G::from_result::<&str>(&Ok(true)) == G::Allow
            && G::from_result::<&str>(&Ok(false)) == G::Deny
    );
    assert!(G::from_result(&Err("e")) == G::Unknown && G::Allow.and(G::Unknown) == G::Unknown);
    assert_eq!(G::Deny.and(G::Unknown), G::Deny);
    let (tid, sid, nil) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::nil());
    let stub = Stub(G::Allow, M::DisabledByKillSwitch);
    assert_eq!(evaluate_grant(&stub, nil, sid, "x").await, G::Unknown);
    assert_eq!(evaluate_grant(&stub, tid, sid, " ").await, G::Unknown);
    assert_eq!(evaluate_grant(&stub, tid, sid, "x").await, G::Allow);
    assert_eq!(check_model(&stub, tid, "m1").await, M::DisabledByKillSwitch);
    assert_eq!(check_model(&stub, nil, "m1").await, M::Unknown);
}

#[test]
fn erasure_policy_and_manifest_invariants() {
    let now = Utc::now();
    let (old, recent) = (now - Duration::days(400), now - Duration::days(30));
    let pol = RetentionPolicy {
        class: D::Regulated,
        min_retention_days: 365,
        max_retention_days: None,
    };
    let eval = |at, holds: &[LegalHold], clk| evaluate_erasure(at, now, &pol, holds, clk);
    let ok = T::Synced { max_skew_ms: 25 };
    assert!(eval(old, &[], ok) == E::AllowErase && eval(recent, &[], ok) == E::RetentionActive);
    let hold = LegalHold {
        hold_id: Uuid::new_v4(),
        reason_code: "a".into(),
        placed_at: recent,
        released_at: None,
    };
    assert!(
        eval(old, &[], T::Degraded) == E::Unknown
            && eval(old, &[hold], T::Unknown) == E::BlockedByLegalHold
    );
    let sig = PayloadSignature {
        algorithm: "ed25519".into(),
        key_id: "k1".into(),
        digest_hex: "beef".into(),
        signed_at: now,
    };
    let m = AuditExportManifest {
        tenant_id: Uuid::new_v4(),
        range_start: recent,
        range_end: now,
        entry_count: 5,
        first_chain_hash: "aa".into(),
        last_chain_hash: "ff".into(),
        range_digest_sha256: "01".into(),
        signature: sig,
    };
    assert!(m.is_well_formed() && !m.canonical_signing_bytes().is_empty());
}
