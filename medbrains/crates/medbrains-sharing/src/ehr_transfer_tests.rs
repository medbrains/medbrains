#![cfg(test)]

use std::fmt::Write;

use chrono::{Duration, Utc};
use medbrains_core::signature::{Ed25519Signer, Signer};
use uuid::Uuid;

use super::{
    PartnerHospitalKey, TransferDecision, TransferInboxAction, TransferRejectReason, sha256_hex,
    sign_transfer_envelope, to_inbox_action, verify_transfer_envelope,
};

/// Builds a synthetic Ed25519 signer and partner key fixture.
fn fixture() -> Result<(Ed25519Signer, PartnerHospitalKey), Box<dyn std::error::Error>> {
    let seed: Vec<u8> = (0u8..32).map(|i| 0x42 ^ i).collect();
    let signer = Ed25519Signer::from_seed(&seed)?;
    let mut hex = String::with_capacity(64);
    for b in signer.public_key() {
        let _ = write!(hex, "{b:02x}");
    }
    Ok((
        signer,
        PartnerHospitalKey {
            hospital_id: Uuid::new_v4(),
            iroh_node_id: "iroh-node-a".into(),
            verifying_key_hex: hex,
            relay_url: "https://relay.example.org".into(),
            revoked_at: None,
            pq_hybrid_ready: true,
        },
    ))
}

#[test]
fn valid_envelope_and_sha256_accept_with_provenance() -> Result<(), Box<dyn std::error::Error>> {
    assert_eq!(
        sha256_hex(b"abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    let (signer, key) = fixture()?;
    let (id, rcpt, now, body) = (
        Uuid::new_v4(),
        Uuid::new_v4(),
        Utc::now(),
        b"{\"type\":\"doc\"}",
    );
    let env = sign_transfer_envelope(id, key.hospital_id, rcpt, body, now, "n1".into(), &signer)?;
    let verdict = verify_transfer_envelope(&env, body, rcpt, Ok(Some(&key)), now);
    let TransferDecision::Accept(ref prov) = verdict else {
        return Err(format!("expected accept, got {verdict:?}").into());
    };
    assert_eq!(prov.source_hospital_id, key.hospital_id);
    assert_eq!(prov.bundle_sha256, env.bundle_sha256);
    let act = to_inbox_action(verdict, key.hospital_id, env.bundle_sha256, now);
    assert!(matches!(act, TransferInboxAction::AcceptAndImport(_)));
    Ok(())
}

#[test]
fn tampered_revoked_and_outage_fail_closed() -> Result<(), Box<dyn std::error::Error>> {
    let (signer, mut key) = fixture()?;
    let (id, rcpt, now, body) = (
        Uuid::new_v4(),
        Uuid::new_v4(),
        Utc::now(),
        b"{\"type\":\"doc\"}",
    );
    let mut env =
        sign_transfer_envelope(id, key.hospital_id, rcpt, body, now, "n2".into(), &signer)?;
    assert_eq!(
        verify_transfer_envelope(&env, b"{}", rcpt, Ok(Some(&key)), now),
        TransferDecision::Reject(TransferRejectReason::DigestMismatch)
    );
    assert_eq!(
        verify_transfer_envelope(&env, body, Uuid::new_v4(), Ok(Some(&key)), now),
        TransferDecision::Reject(TransferRejectReason::RecipientMismatch)
    );
    assert_eq!(
        verify_transfer_envelope(&env, body, rcpt, Ok(None), now),
        TransferDecision::Reject(TransferRejectReason::UnknownPartner)
    );
    let outage = verify_transfer_envelope(&env, body, rcpt, Err("offline"), now);
    assert!(matches!(outage, TransferDecision::Unknown(_)));
    let act = to_inbox_action(outage, key.hospital_id, env.bundle_sha256.clone(), now);
    assert!(matches!(act, TransferInboxAction::Quarantine { .. }));
    key.revoked_at = Some(now - Duration::seconds(5));
    assert_eq!(
        verify_transfer_envelope(&env, body, rcpt, Ok(Some(&key)), now),
        TransferDecision::Reject(TransferRejectReason::PartnerRevoked)
    );
    key.revoked_at = None;
    env.nonce = "tampered".into();
    assert_eq!(
        verify_transfer_envelope(&env, body, rcpt, Ok(Some(&key)), now),
        TransferDecision::Reject(TransferRejectReason::InvalidSignature)
    );
    Ok(())
}
