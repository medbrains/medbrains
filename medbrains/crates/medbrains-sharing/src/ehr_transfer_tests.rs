#![cfg(test)]

use std::fmt::Write;

use chrono::{Duration, Utc};
use medbrains_core::signature::{Ed25519Signer, Signer};
use uuid::Uuid;

use super::{
    DEFAULT_MAX_SKEW_SECS, NonceReplayCache, PartnerHospitalKey, TransferDecision as Td,
    TransferInboxAction as Act, TransferRejectReason as Trr, sha256_hex, sign_transfer_envelope,
    to_inbox_action, verify_transfer_envelope,
};

/// Builds a synthetic Ed25519 signer and partner key fixture.
fn fixture() -> Result<(Ed25519Signer, PartnerHospitalKey), Box<dyn std::error::Error>> {
    let seed: Vec<u8> = (0u8..32).map(|i| 0x42 ^ i).collect();
    let signer = Ed25519Signer::from_seed(&seed)?;
    let mut hex = String::with_capacity(64);
    for byte in signer.public_key() {
        let _ = write!(hex, "{byte:02x}");
    }
    let key = PartnerHospitalKey {
        hospital_id: Uuid::new_v4(),
        iroh_node_id: "iroh-node-a".into(),
        verifying_key_hex: hex,
        relay_url: "https://relay.example.org".into(),
        revoked_at: None,
        pq_hybrid_ready: true,
    };
    Ok((signer, key))
}

#[test]
fn transfer_verification_enforces_sig_replay_freshness_and_fail_closed()
-> Result<(), Box<dyn std::error::Error>> {
    let abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    let two_blk = "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1";
    assert_eq!(sha256_hex(b"abc"), abc);
    assert_eq!(
        sha256_hex(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
        two_blk
    );
    let (signer, key) = fixture()?;
    let (id, rcpt) = (Uuid::new_v4(), Uuid::new_v4());
    let (now, body) = (Utc::now(), b"{\"t\":\"doc\"}");
    let (skew, hid) = (Duration::seconds(DEFAULT_MAX_SKEW_SECS), key.hospital_id);
    let mut nonces = NonceReplayCache::default();
    let env = sign_transfer_envelope(id, hid, rcpt, body, now, "n1".into(), &signer)?;
    let mut chk = |e, b, r, p| verify_transfer_envelope(e, b, r, p, now, skew, &mut nonces);
    let verdict = chk(&env, body, rcpt, Ok(Some(&key)));
    let Td::Accept(ref prov) = verdict else {
        return Err(format!("expected accept, got {verdict:?}").into());
    };
    assert_eq!(prov.source_hospital_id, hid);
    assert_eq!(prov.bundle_sha256, env.bundle_sha256);
    let act = to_inbox_action(verdict, hid);
    assert!(matches!(act, Act::AcceptAndImport(_)));
    let ok = Ok(Some(&key));
    assert_eq!(chk(&env, body, rcpt, ok), Td::Reject(Trr::ReplayedNonce));
    let old = now - Duration::seconds(DEFAULT_MAX_SKEW_SECS + 10);
    let stale = sign_transfer_envelope(id, hid, rcpt, body, old, "n2".into(), &signer)?;
    assert_eq!(chk(&stale, body, rcpt, ok), Td::Reject(Trr::StaleTimestamp));
    let e2 = sign_transfer_envelope(id, hid, rcpt, body, now, "n3".into(), &signer)?;
    assert_eq!(chk(&e2, b"{}", rcpt, ok), Td::Reject(Trr::DigestMismatch));
    assert_eq!(
        chk(&e2, body, Uuid::new_v4(), ok),
        Td::Reject(Trr::RecipientMismatch)
    );
    assert_eq!(
        chk(&e2, body, rcpt, Ok(None)),
        Td::Reject(Trr::UnknownPartner)
    );
    let out = chk(&e2, body, rcpt, Err("offline"));
    assert!(matches!(to_inbox_action(out, hid), Act::Quarantine(_, _)));
    let mut rev_key = key.clone();
    rev_key.revoked_at = Some(now - Duration::seconds(5));
    let rev = chk(&e2, body, rcpt, Ok(Some(&rev_key)));
    assert_eq!(rev, Td::Reject(Trr::PartnerRevoked));
    let mut bad_env = e2.clone();
    bad_env.nonce = "tampered".into();
    assert_eq!(
        chk(&bad_env, body, rcpt, ok),
        Td::Reject(Trr::InvalidSignature)
    );
    drop(chk);
    let mut small = NonceReplayCache::new(1);
    let ea = sign_transfer_envelope(id, hid, rcpt, body, now, "a".into(), &signer)?;
    let eb = sign_transfer_envelope(id, hid, rcpt, body, now, "b".into(), &signer)?;
    let v = |e: &_, t, c: &mut _| verify_transfer_envelope(e, body, rcpt, ok, t, skew, c);
    assert!(matches!(v(&ea, now, &mut small), Td::Accept(_)));
    assert!(matches!(v(&eb, now, &mut small), Td::Unknown(_)));
    assert_eq!(v(&ea, now, &mut small), Td::Reject(Trr::ReplayedNonce));
    let later = now + skew + skew + Duration::seconds(1);
    let ec = sign_transfer_envelope(id, hid, rcpt, body, later, "c".into(), &signer)?;
    assert!(matches!(v(&ec, later, &mut small), Td::Accept(_)));
    Ok(())
}
