//! Unit tests for hybrid Ed25519 + ML-DSA-65 OS update verification (`OS-UPDATE-PQ-KEY.md` 3a.1).

use aws_lc_rs::signature::{Ed25519KeyPair, KeyPair, ML_DSA_65_SIGNING, PqdsaKeyPair};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;

use super::{KeyAlg, POLICY_FILE, Policy, TrustedKey, load_policy, verify_with_policy};
use crate::manifest::{DEBUG_IMAGE_MARK, load_keys};

/// Deterministic non-repeating test seed.
fn seed(tag: u8) -> [u8; 32] {
    std::array::from_fn(|i| tag.wrapping_add(u8::try_from(i).unwrap_or(0)))
}

/// Builds an Ed25519 keypair, its [`TrustedKey`], and a signature line over `msg`.
fn ed_signed(id: &str, tag: u8, msg: &[u8]) -> Result<(TrustedKey, String), String> {
    let p = Ed25519KeyPair::from_seed_unchecked(&seed(tag)).map_err(|_| "ed")?;
    let tk = TrustedKey::parse(id, &STANDARD.encode(p.public_key())).ok_or("ed")?;
    Ok((tk, format!("{id} {}\n", STANDARD.encode(p.sign(msg)))))
}

/// Builds an ML-DSA-65 keypair, its [`TrustedKey`], raw `.pub` text, and a signature line over `msg`.
fn pq_signed(id: &str, tag: u8, msg: &[u8]) -> Result<(TrustedKey, String, String), String> {
    let p = PqdsaKeyPair::from_seed(&ML_DSA_65_SIGNING, &seed(tag)).map_err(|_| "pq")?;
    let pub_text = format!("ml-dsa-65 {}", STANDARD.encode(p.public_key().as_ref()));
    let tk = TrustedKey::parse(id, &pub_text).ok_or("pq")?;
    let mut sig = vec![0u8; ML_DSA_65_SIGNING.signature_len()];
    p.sign(msg, &mut sig).map_err(|_| "sign")?;
    Ok((tk, pub_text, format!("{id} {}\n", STANDARD.encode(&sig))))
}

#[test]
fn hybrid_and_policy_and_fail_closed_bad_line() -> Result<(), String> {
    let msg = br#"{"version":"2.0.0"}"#;
    let ((tk_a, ea), (tk_b, eb)) = (ed_signed("root-a", 1, msg)?, ed_signed("root-b", 2, msg)?);
    let ((tk_pa, _, pa), (tk_pb, _, pb)) =
        (pq_signed("pq-a", 11, msg)?, pq_signed("pq-b", 12, msg)?);
    assert_eq!(tk_a.alg(), KeyAlg::Ed25519);
    assert_eq!(tk_pa.alg(), KeyAlg::MlDsa65);
    let keys = [tk_a, tk_b, tk_pa, tk_pb];
    let (both, p1) = (Policy::new(2, 2), Policy::new(2, 0));
    let ed_pair = format!("{ea}{eb}");
    assert_eq!(
        verify_with_policy(msg, &format!("{ed_pair}{pa}{pb}"), &keys, both)?.len(),
        4
    );
    assert!(verify_with_policy(msg, &ed_pair, &keys, both).is_err());
    assert!(verify_with_policy(msg, &format!("{ed_pair}{pa}{pa}"), &keys, both).is_err());
    assert!(verify_with_policy(msg, &format!("{ed_pair}{pa}"), &keys, p1).is_ok());
    let bad = format!("{ed_pair}pq-a {}\n", STANDARD.encode(vec![0xABu8; 3_309]));
    assert!(verify_with_policy(msg, &bad, &keys, p1).is_err());
    assert!(verify_with_policy(msg, &format!("{ed_pair}pq-a\n"), &keys, p1).is_err());
    let five = format!("{ed_pair}{pa}{pb}extra AAAA\n");
    assert!(verify_with_policy(msg, &five, &keys, both).is_err());
    Ok(())
}

#[test]
fn policy_parsing_and_pq_test_key_gating_fail_closed() -> Result<(), String> {
    assert_eq!(
        Policy::parse("ed25519 2\nml-dsa-65 2\n"),
        Ok(Policy::new(2, 2))
    );
    for bad in [
        "",
        "ed25519 0\nml-dsa-65 0",
        "ed25519 2\ned25519 1",
        "slh-dsa 2",
        "ed25519 x",
        "ed25519 2 x",
    ] {
        assert!(Policy::parse(bad).is_err());
    }
    let zero = format!("ml-dsa-65 {}", STANDARD.encode([0u8; 1_952]));
    assert!(TrustedKey::parse("bad", &zero).is_none());
    assert!(TrustedKey::parse("bad", "x AAAA").is_none());
    let dir = std::env::temp_dir().join(format!("mb-pq-policy-{}", std::process::id()));
    drop(std::fs::remove_dir_all(&dir));
    assert!(std::fs::create_dir_all(&dir).is_ok());
    assert!(std::fs::write(dir.join("threshold"), "2\n").is_ok());
    assert_eq!(load_policy(&dir), Ok(Policy::ed25519_only(2)));
    assert!(std::fs::write(dir.join(POLICY_FILE), "garbage\n").is_ok());
    assert!(load_policy(&dir).is_err());
    let (_, pub_file, _) = pq_signed("test-pq-a", 41, b"m")?;
    assert!(std::fs::write(dir.join("test-pq-a.pub"), &pub_file).is_ok());
    assert!(load_keys(&dir).is_empty());
    assert!(std::fs::write(dir.join(DEBUG_IMAGE_MARK), "").is_ok());
    let loaded = load_keys(&dir);
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].alg(), KeyAlg::MlDsa65);
    assert!(std::fs::remove_dir_all(&dir).is_ok());
    Ok(())
}
