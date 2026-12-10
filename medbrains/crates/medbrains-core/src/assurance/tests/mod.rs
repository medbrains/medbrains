#![cfg(test)]
//! Unit tests for `connectors`, `assurance`, and `partner_packs`.
use async_trait::async_trait;
use chrono::Utc;
use serde_json::json;
use uuid::Uuid;

use super::partner_packs::{PartnerType as PT, partner_pack};
use super::{
    AppLevel as A, AuthStrength as U, DataTier as T, DeviceLevel as D, EnforcementMode as M,
    PersonProofing as P, PolicyOutcome as O, SessionAssurance as SA, evaluate_policy as eval,
    floor_for_tier,
};
use crate::connectors::{
    Connector, ConnectorCapability as Cap, ConnectorMetadata, ConnectorMode as Mode,
    ConnectorOutcome as Out, OutboxEnvelope, PayloadSignature, ValidatedEnvelope,
};
struct Stub;
#[async_trait]
impl Connector for Stub {
    fn metadata(&self) -> ConnectorMetadata {
        ConnectorMetadata {
            id: "stub",
            version: "1.0.0",
            capabilities: &[Cap::LabResults],
        }
    }
    async fn dispatch(&self, env: &ValidatedEnvelope<'_>) -> Out {
        match env.as_inner().mode {
            Mode::Sandbox => Out::Delivered("s1".into()),
            Mode::Live => Out::Retryable("busy".into(), 5),
        }
    }
}
/// Builds a signed outbox envelope for connector contract tests.
fn env(mode: Mode, capability: Cap, key: &str, digest: &str) -> OutboxEnvelope {
    let now = Utc::now();
    let signature = PayloadSignature {
        algorithm: "ed25519".into(),
        key_id: "k1".into(),
        digest_hex: digest.into(),
        signed_at: now,
    };
    OutboxEnvelope {
        idempotency_key: key.into(),
        tenant_id: Uuid::nil(),
        mode,
        capability,
        payload: json!({"ok": true}),
        signature,
        created_at: now,
    }
}
#[tokio::test]
async fn connector_enforces_validation_and_dispatches() {
    assert_eq!(Stub.metadata().version, "1.0.0");
    assert!(Stub.supports(Cap::LabResults) && !Stub.supports(Cap::Payment));
    let sbx = env(Mode::Sandbox, Cap::LabResults, "k", "ab");
    assert_eq!(Stub.send_checked(&sbx).await, Out::Delivered("s1".into()));
    let live = env(Mode::Live, Cap::LabResults, "k", "ab");
    assert!(matches!(
        Stub.send_checked(&live).await,
        Out::Retryable(_, 5)
    ));
    for (k, d, c) in [
        ("", "ab", Cap::LabResults),
        ("k", "", Cap::LabResults),
        ("k", "ab", Cap::Payment),
    ] {
        let out = Stub.send_checked(&env(Mode::Sandbox, c, k, d)).await;
        assert!(matches!(out, Out::PermanentFailure(_, _)));
    }
}
#[test]
fn assurance_tristate_and_partner_packs() {
    let mut s = SA {
        auth: Some(U::Aal3),
        proofing: Some(P::Ial3),
        device: Some(D::D3),
        app: Some(A::A2),
    };
    assert_eq!(eval(&s, T::BreakGlass, M::Enforce).outcome, O::Allow);
    s.auth = Some(U::Aal1);
    let den = eval(&s, T::ClinicalPhi, M::Enforce);
    let obs = eval(&s, T::ClinicalPhi, M::Observe);
    assert_eq!((den.outcome, den.would_deny), (O::Deny, true));
    assert_eq!((obs.outcome, obs.would_deny), (O::Allow, true));
    s.auth = Some(U::Aal3);
    s.device = None;
    assert_eq!(eval(&s, T::ClinicalPhi, M::Enforce).outcome, O::Unknown);
    assert!(floor_for_tier(T::BreakGlass).device >= floor_for_tier(T::ClinicalPhi).device);
    for kind in [
        PT::InsurerTpa,
        PT::OutsideLab,
        PT::PaymentGateway,
        PT::Government,
        PT::Vendor,
        PT::PharmaDistributor,
    ] {
        let p = partner_pack(kind);
        assert!(p.requires_audit_trail && (30..=90).contains(&p.credential_rotation_days));
        assert!(!p.allows_tier(T::RestrictedMhca) && !p.allows_tier(T::BreakGlass));
    }
    let gov = partner_pack(PT::Government);
    s.auth = Some(U::Aal2);
    s.device = Some(D::D2);
    let g_den = gov.evaluate(&s, T::ClinicalPhi, M::Enforce);
    assert_eq!(g_den.outcome, O::Deny);
    assert!(gov.evaluate(&s, T::RestrictedMhca, M::Observe).would_deny);
}
