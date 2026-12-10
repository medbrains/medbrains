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
    ConnectorOutcome as Out, OutboxEnvelope, PayloadSignature,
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
    async fn dispatch(&self, env: &OutboxEnvelope) -> Out {
        if let Err(err) = self.validate_envelope(env) {
            return err;
        }
        match env.mode {
            Mode::Sandbox => Out::Delivered("s1".into()),
            Mode::Live => Out::Retryable("busy".into(), 5),
        }
    }
}
/// Builds a signed outbox envelope for connector contract tests.
fn env(mode: Mode, capability: Cap, key: &str, digest: &str) -> OutboxEnvelope {
    let now = Utc::now();
    OutboxEnvelope {
        idempotency_key: key.into(),
        tenant_id: Uuid::nil(),
        mode,
        capability,
        payload: json!({"ok": true}),
        signature: PayloadSignature {
            algorithm: "ed25519".into(),
            key_id: "k1".into(),
            digest_hex: digest.into(),
            signed_at: now,
        },
        created_at: now,
    }
}
/// Builds a full session assurance fixture.
const fn sa(a: U, p: P, d: D, app: A) -> SA {
    SA {
        auth: Some(a),
        proofing: Some(p),
        device: Some(d),
        app: Some(app),
    }
}
#[tokio::test]
async fn connector_validates_envelope_and_dispatches() {
    assert_eq!(Stub.metadata().version, "1.0.0");
    assert!(Stub.supports(Cap::LabResults) && !Stub.supports(Cap::Payment));
    let sbx = Stub
        .dispatch(&env(Mode::Sandbox, Cap::LabResults, "k", "ab"))
        .await;
    assert_eq!(sbx, Out::Delivered("s1".into()));
    let live = Stub
        .dispatch(&env(Mode::Live, Cap::LabResults, "k", "ab"))
        .await;
    assert!(matches!(live, Out::Retryable(_, 5)));
    for (k, d, c) in [
        ("", "ab", Cap::LabResults),
        ("k", "", Cap::LabResults),
        ("k", "ab", Cap::Payment),
    ] {
        assert!(matches!(
            Stub.dispatch(&env(Mode::Sandbox, c, k, d)).await,
            Out::PermanentFailure(_, _)
        ));
    }
}
#[test]
fn assurance_tristate_and_partner_packs() {
    let full = sa(U::Aal3, P::Ial3, D::D3, A::A2);
    let weak = SA {
        auth: Some(U::Aal1),
        ..full
    };
    let unk = SA {
        device: None,
        ..full
    };
    assert_eq!(eval(&full, T::BreakGlass, M::Enforce).outcome, O::Allow);
    let den = eval(&weak, T::ClinicalPhi, M::Enforce);
    assert_eq!((den.outcome, den.would_deny), (O::Deny, true));
    let obs = eval(&weak, T::ClinicalPhi, M::Observe);
    assert_eq!((obs.outcome, obs.would_deny), (O::Allow, true));
    assert_eq!(eval(&unk, T::ClinicalPhi, M::Enforce).outcome, O::Unknown);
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
        assert!(p.requires_audit_trail && (1..=90).contains(&p.credential_rotation_days));
        assert!(!p.allows_tier(T::RestrictedMhca) && !p.allows_tier(T::BreakGlass));
    }
    let gov = partner_pack(PT::Government);
    let mid = sa(U::Aal2, P::Ial2, D::D2, A::A2);
    assert_eq!(
        gov.evaluate(&mid, T::ClinicalPhi, M::Enforce).outcome,
        O::Deny
    );
    assert!(gov.evaluate(&mid, T::RestrictedMhca, M::Observe).would_deny);
}
