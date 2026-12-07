//! Unit tests for typed Ed25519 + ML-DSA-65 bundle keygen and signing (`OS-UPDATE-PQ-KEY.md` 3a.2).
#![cfg(test)]

use std::fs;
use std::os::unix::fs::PermissionsExt;

use super::{
    generate_from_seed, keygen_to_files, parse_private_key, round_trip_verify, sign_bundle,
    sign_manifest_bytes, validate_seed, verify_pub_fingerprint,
};
use crate::manifest::{MANIFEST_FILE, SIGNATURE_FILE};
use crate::pq_verify::{KeyAlg, Policy, TrustedKey, verify_with_policy};

/// Builds a deterministic non-repeating 32-byte test seed from `tag`.
fn sample_seed(tag: u8) -> [u8; 32] {
    std::array::from_fn(|i| tag.wrapping_add(u8::try_from(i).unwrap_or(0)))
}

/// Constant-byte seeds, fingerprint mismatches, tampered round-trips, and bad key ids fail closed.
#[test]
fn rejects_bad_seeds_fingerprints_and_round_trips_both_algorithms() -> Result<(), String> {
    assert!(validate_seed(&[0_u8; 32]).is_err() && validate_seed(&[0xAA_u8; 32]).is_err());
    assert!(generate_from_seed(KeyAlg::Ed25519, [0_u8; 32]).is_err());
    assert!(generate_from_seed(KeyAlg::MlDsa65, [0x55_u8; 32]).is_err());
    let ed = generate_from_seed(KeyAlg::Ed25519, sample_seed(1))?;
    let pq = generate_from_seed(KeyAlg::MlDsa65, sample_seed(2))?;
    assert!(!ed.pub_text.starts_with("ed25519 ") && pq.pub_text.starts_with("ml-dsa-65 "));
    assert_eq!(parse_private_key(&ed.key_text)?.0, KeyAlg::Ed25519);
    assert_eq!(parse_private_key(&pq.key_text)?.0, KeyAlg::MlDsa65);
    assert!(parse_private_key("slh-dsa AAAA").is_err());
    let msg = br#"{"version":"3.0.0"}"#;
    let ed_line = sign_manifest_bytes("root-a", &ed.key_text, msg, Some(&ed.pub_sha256))?;
    let pq_fp = format!("sha256:{}", pq.pub_sha256.to_uppercase());
    let pq_line = sign_manifest_bytes("pq-a", &pq.key_text, msg, Some(&pq_fp))?;
    let keys = [
        TrustedKey::parse("root-a", &ed.pub_text).ok_or("ed")?,
        TrustedKey::parse("pq-a", &pq.pub_text).ok_or("pq")?,
    ];
    let ok = verify_with_policy(
        msg,
        &format!("{ed_line}{pq_line}"),
        &keys,
        Policy::new(1, 1),
    )?;
    assert_eq!(ok.len(), 2);
    for fp in ["0".repeat(64), "abcd".to_owned(), "z".repeat(64)] {
        assert!(sign_manifest_bytes("pq-a", &pq.key_text, msg, Some(&fp)).is_err());
    }
    for bad_id in ["bad id", ""] {
        assert!(sign_manifest_bytes(bad_id, &pq.key_text, msg, None).is_err());
    }
    assert!(verify_pub_fingerprint(b"abc", "short").is_err());
    assert!(round_trip_verify(KeyAlg::MlDsa65, "pq-a", &pq.pub_text, msg, &[0_u8; 3_309]).is_err());
    Ok(())
}

/// `keygen_to_files` writes `0600` `.key`, protects existing `.pub`, and signs bundles end-to-end.
#[test]
fn keygen_writes_0600_preserves_existing_pub_and_signs_hybrid_bundle() -> Result<(), String> {
    let dir = std::env::temp_dir().join(format!("mb-bundle-sign-{}", std::process::id()));
    drop(fs::remove_dir_all(&dir));
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let ed_fp = keygen_to_files(KeyAlg::Ed25519, &dir.join("root-a").to_string_lossy())?;
    let pq_fp = keygen_to_files(KeyAlg::MlDsa65, &dir.join("pq-a").to_string_lossy())?;
    assert_eq!((ed_fp.len(), pq_fp.len()), (64, 64));
    let read = |p| fs::read_to_string(p).map_err(|e| e.to_string());
    let mode = fs::metadata(dir.join("pq-a.key"))
        .map_err(|e| e.to_string())?
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o600);
    assert!(keygen_to_files(KeyAlg::MlDsa65, &dir.join("pq-a").to_string_lossy()).is_err());
    fs::write(dir.join("keep.pub"), "keep-me\n").map_err(|e| e.to_string())?;
    assert!(keygen_to_files(KeyAlg::MlDsa65, &dir.join("keep").to_string_lossy()).is_err());
    assert_eq!(read(dir.join("keep.pub"))?, "keep-me\n");
    assert!(!dir.join("keep.key").exists());
    let bundle = dir.join("bundle");
    fs::create_dir_all(&bundle).map_err(|e| e.to_string())?;
    let manifest = br#"{"format":1,"version":"3.1.0"}"#;
    fs::write(bundle.join(MANIFEST_FILE), manifest).map_err(|e| e.to_string())?;
    sign_bundle(&bundle, "root-a", &dir.join("root-a.key"), Some(&ed_fp))?;
    assert!(sign_bundle(&bundle, "root-a", &dir.join("root-a.key"), Some(&ed_fp)).is_err());
    sign_bundle(&bundle, "pq-a", &dir.join("pq-a.key"), Some(&pq_fp))?;
    let (sigs, tk_ed, tk_pq) = (
        read(bundle.join(SIGNATURE_FILE))?,
        TrustedKey::parse("root-a", &read(dir.join("root-a.pub"))?).ok_or("ed")?,
        TrustedKey::parse("pq-a", &read(dir.join("pq-a.pub"))?).ok_or("pq")?,
    );
    assert_eq!(
        verify_with_policy(manifest, &sigs, &[tk_ed, tk_pq], Policy::new(1, 1))?.len(),
        2
    );
    drop(fs::remove_dir_all(&dir));
    Ok(())
}
