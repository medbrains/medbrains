#![cfg(test)]
use chrono::{Duration, Utc};
use serde_json::json;
use uuid::Uuid;

use super::{
    AuditExportManifest, DataClass as D, ErasureDecision as E, GrantDecision as G, GrantGate,
    LegalHold, ModelGovernanceGate, ModelGovernanceStatus as M, RetentionPolicy,
    TrustedTimeStatus as T, check_model, evaluate_erasure, evaluate_grant,
};

struct Stub(G, M);
impl GrantGate for Stub {
    /// Returns the configured tri-state grant decision.
    fn check_grant(&self, _: Uuid, _: Uuid, _: &str) -> impl Future<Output = G> {
        std::future::ready(self.0)
    }
}
impl ModelGovernanceGate for Stub {
    /// Returns the configured model governance status.
    fn status(&self, _: Uuid, _: &str) -> impl Future<Output = M> {
        std::future::ready(self.1)
    }
}

#[tokio::test]
async fn tri_state_gates_and_classifications_hold() {
    assert!(D::Public < D::Internal && D::Internal < D::Confidential);
    assert!(D::Confidential < D::Restricted && D::Restricted < D::Regulated);
    let s = T::Synced { max_skew_ms: 50 };
    assert!(s.is_synced_within(50) && !s.is_synced_within(10) && !T::Degraded.is_synced_within(50));
    assert!(
        G::from_result::<&str>(&Ok(true)) == G::Allow
            && G::from_result::<&str>(&Ok(false)) == G::Deny
    );
    assert!(G::from_result(&Err("e")) == G::Unknown && G::Allow.and(G::Unknown) == G::Unknown);
    let (tid, sid, nil) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::nil());
    let stub = Stub(G::Allow, M::DisabledByKillSwitch);
    assert_eq!(G::Deny.and(G::Unknown), G::Deny);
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
    let id = Uuid::new_v4();
    let pol = RetentionPolicy {
        class: D::Regulated,
        min_retention_days: 365,
        max_retention_days: None,
    };
    let eval = |at, holds: &[LegalHold], clk| evaluate_erasure(at, now, &pol, holds, clk);
    let ok = T::Synced { max_skew_ms: 25 };
    assert!(eval(old, &[], ok) == E::AllowErase && eval(recent, &[], ok) == E::RetentionActive);
    let mk = |r: Option<chrono::DateTime<Utc>>| {
        let j = json!({"hold_id":id,"reason_code":"x","placed_at":recent,"released_at":r});
        serde_json::from_value::<LegalHold>(j)
    };
    assert!(eval(old, &[], T::Degraded) == E::Unknown);
    if let (Ok(hold), Ok(fut)) = (mk(None), mk(Some(now + Duration::days(1)))) {
        assert_eq!(eval(old, &[hold], T::Unknown), E::BlockedByLegalHold);
        assert_eq!(eval(old, &[fut], ok), E::BlockedByLegalHold);
    }
    let mj = json!({"tenant_id":id,"range_start":recent,"range_end":now,"entry_count":5,"first_chain_hash":"a","last_chain_hash":"f","range_digest_sha256":"1","signature":{"algorithm":"ed25519","key_id":"k","digest_hex":"b","signed_at":now}});
    assert!(
        matches!(serde_json::from_value::<AuditExportManifest>(mj), Ok(v) if v.is_well_formed() && !v.canonical_signing_bytes().is_empty())
    );
}
