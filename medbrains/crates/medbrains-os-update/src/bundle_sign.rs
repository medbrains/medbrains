//! Typed Ed25519 + NIST FIPS 204 ML-DSA-65 key generation and bundle signing (`OS-UPDATE-PQ-KEY.md` 3a.2).
//! Refuses constant-byte seeds, self-tests sign+verify before writing, and checks `--pub-sha256`.

use std::fs::{self, File};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

use aws_lc_rs::signature::{Ed25519KeyPair, KeyPair, ML_DSA_65_SIGNING, PqdsaKeyPair};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::manifest::{MANIFEST_FILE, SIGNATURE_FILE};
use crate::pq_verify::{KeyAlg, Policy, TrustedKey, verify_with_policy};

/// Seed length in bytes for both Ed25519 and ML-DSA-65.
pub const SEED_LEN: usize = 32;
const SELF_TEST_MSG: &[u8] = b"medbrains-os-bundle round-trip self-test";

/// Validated keypair (`alg`, `.pub` text, zeroized `.key` text, raw public-key SHA-256 hex).
#[derive(Debug)]
pub struct GeneratedKey {
    pub alg: KeyAlg,
    pub pub_text: String,
    pub key_text: Zeroizing<String>,
    pub pub_sha256: String,
}

/// Rejects any 32-byte seed whose bytes are all identical (stuck RNG or all zeros).
pub fn validate_seed(seed: &[u8; SEED_LEN]) -> Result<(), String> {
    if seed.windows(2).all(|p| p[0] == p[1]) {
        return Err("Refusing constant-byte seed.".to_owned());
    }
    Ok(())
}
/// Verifies `public_key` against an expected 64-char hex SHA-256 fingerprint (optional `sha256:`).
pub fn verify_pub_fingerprint(public_key: &[u8], expected: &str) -> Result<(), String> {
    let t = expected.trim();
    let hex_part = t
        .strip_prefix("sha256:")
        .or_else(|| t.strip_prefix("SHA256:"))
        .unwrap_or(t);
    if hex_part.len() != 64 {
        return Err("Public key fingerprint must be 64 hex characters (SHA-256).".to_owned());
    }
    let want = hex::decode(hex_part).map_err(|_| "Invalid hex in fingerprint.".to_owned())?;
    let actual = Sha256::digest(public_key);
    if actual.iter().zip(&want).fold(0_u8, |a, (x, y)| a | (x ^ y)) != 0 {
        return Err(format!(
            "Public key SHA-256 mismatch (actual: {}).",
            hex::encode(actual)
        ));
    }
    Ok(())
}
/// Parses a `.key` file into `(alg, zeroizing_seed)`: unprefixed `<b64>` or `<alg> <b64>`.
pub fn parse_private_key(text: &str) -> Result<(KeyAlg, Zeroizing<[u8; SEED_LEN]>), String> {
    let mut parts = text.split_whitespace();
    let (alg, b64) = match (parts.next(), parts.next(), parts.next()) {
        (Some(b64), None, None) => (KeyAlg::Ed25519, b64),
        (Some(id), Some(b64), None) => (KeyAlg::from_id(id).ok_or("Unsupported key alg.")?, b64),
        _ => return Err("Private key file must be `<base64>` or `<alg> <base64>`.".to_owned()),
    };
    let raw = Zeroizing::new(
        STANDARD
            .decode(b64)
            .map_err(|e| format!("Bad base64 key: {e}"))?,
    );
    let seed = Zeroizing::new(
        raw.as_slice()
            .try_into()
            .map_err(|_| "A private key seed must be 32 bytes.".to_owned())?,
    );
    validate_seed(&seed)?;
    Ok((alg, seed))
}
/// Formats an unprefixed Ed25519 or prefixed ML-DSA-65 base64 key line.
fn format_typed(alg: KeyAlg, bytes: &[u8]) -> String {
    let b64 = STANDARD.encode(bytes);
    if alg == KeyAlg::Ed25519 {
        format!("{b64}\n")
    } else {
        format!("{} {b64}\n", alg.id())
    }
}

/// Derives raw public key bytes and signs `message` using `(alg, seed)`.
fn derive_and_sign(
    alg: KeyAlg,
    seed: &[u8; SEED_LEN],
    msg: &[u8],
) -> Result<(Vec<u8>, Vec<u8>), String> {
    match alg {
        KeyAlg::Ed25519 => {
            let p = Ed25519KeyPair::from_seed_unchecked(seed).map_err(|_| "Ed25519 key failed.")?;
            Ok((
                p.public_key().as_ref().to_vec(),
                p.sign(msg).as_ref().to_vec(),
            ))
        }
        KeyAlg::MlDsa65 => {
            let p = PqdsaKeyPair::from_seed(&ML_DSA_65_SIGNING, seed)
                .map_err(|_| "ML-DSA-65 key derivation failed.")?;
            let mut sig = vec![0_u8; ML_DSA_65_SIGNING.signature_len()];
            p.sign(msg, &mut sig)
                .map_err(|_| "ML-DSA-65 signing failed.")?;
            Ok((p.public_key().as_ref().to_vec(), sig))
        }
    }
}

/// Verifies that `(key_id, pub_text, sig)` passes the updater's `verify_with_policy`.
fn round_trip_verify(
    alg: KeyAlg,
    key_id: &str,
    pub_text: &str,
    msg: &[u8],
    sig: &[u8],
) -> Result<String, String> {
    let tk = TrustedKey::parse(key_id, pub_text).ok_or("Derived public key failed parser.")?;
    if tk.alg() != alg {
        return Err("Derived public key algorithm mismatch.".to_owned());
    }
    let line = format!("{key_id} {}\n", STANDARD.encode(sig));
    let policy = Policy::new(
        usize::from(alg == KeyAlg::Ed25519),
        usize::from(alg == KeyAlg::MlDsa65),
    );
    verify_with_policy(msg, &line, &[tk], policy)
        .map_err(|e| format!("Sign/verify round-trip self-test failed: {e}"))?;
    Ok(line)
}
/// Derives a keypair from `seed` and refuses it on constant-byte seed or failed round-trip.
pub fn generate_from_seed(alg: KeyAlg, seed: [u8; SEED_LEN]) -> Result<GeneratedKey, String> {
    let seed = Zeroizing::new(seed);
    validate_seed(&seed)?;
    let (pub_bytes, sig) = derive_and_sign(alg, &seed, SELF_TEST_MSG)?;
    let pub_text = format_typed(alg, &pub_bytes);
    round_trip_verify(alg, "self-test", &pub_text, SELF_TEST_MSG, &sig)?;
    let (key_text, pub_sha256) = (
        Zeroizing::new(format_typed(alg, &*seed)),
        hex::encode(Sha256::digest(&pub_bytes)),
    );
    Ok(GeneratedKey {
        alg,
        pub_text,
        key_text,
        pub_sha256,
    })
}
/// Creates a new file with `mode` and cleans it up only if writing fails (never deletes existing).
fn write_new_file(path: &str, mode: u32, bytes: &[u8]) -> Result<(), String> {
    let mut f = File::options()
        .write(true)
        .create_new(true)
        .mode(mode)
        .open(path)
        .map_err(|e| format!("{path}: {e}"))?;
    if let Err(err) = f.write_all(bytes) {
        drop(fs::remove_file(path));
        return Err(format!("{path}: {err}"));
    }
    Ok(())
}
/// Generates a fresh self-tested keypair for `alg` and writes `<prefix>.key` (`0600`) and `.pub`.
pub fn keygen_to_files(alg: KeyAlg, prefix: &str) -> Result<String, String> {
    let mut seed = Zeroizing::new([0_u8; SEED_LEN]);
    getrandom::fill(seed.as_mut()).map_err(|e| e.to_string())?;
    let key = generate_from_seed(alg, *seed)?;
    let (kp, pp) = (format!("{prefix}.key"), format!("{prefix}.pub"));
    write_new_file(&kp, 0o600, key.key_text.as_bytes())?;
    if let Err(err) = write_new_file(&pp, 0o644, key.pub_text.as_bytes()) {
        drop(fs::remove_file(&kp));
        return Err(err);
    }
    Ok(key.pub_sha256)
}
/// Produces and self-verifies a `manifest.sig` line for `manifest`, checking `expected_pub_sha256`.
pub fn sign_manifest_bytes(
    key_id: &str,
    key_text: &str,
    manifest: &[u8],
    expected_pub_sha256: Option<&str>,
) -> Result<String, String> {
    if key_id.is_empty() || key_id.chars().any(char::is_whitespace) {
        return Err("Key id must be non-empty and contain no whitespace.".to_owned());
    }
    let (alg, seed) = parse_private_key(key_text)?;
    let (pub_bytes, sig) = derive_and_sign(alg, &seed, manifest)?;
    if let Some(expected) = expected_pub_sha256 {
        verify_pub_fingerprint(&pub_bytes, expected)?;
    }
    round_trip_verify(alg, key_id, &format_typed(alg, &pub_bytes), manifest, &sig)
}
/// Signs `manifest.json` in `bundle_dir` and atomically appends a verified line to `manifest.sig`.
pub fn sign_bundle(
    bundle_dir: &Path,
    key_id: &str,
    key_file: &Path,
    expected_pub_sha256: Option<&str>,
) -> Result<(), String> {
    let key_text = Zeroizing::new(fs::read_to_string(key_file).map_err(|e| e.to_string())?);
    let manifest = fs::read(bundle_dir.join(MANIFEST_FILE)).map_err(|e| e.to_string())?;
    let line = sign_manifest_bytes(key_id, &key_text, &manifest, expected_pub_sha256)?;
    let lock = File::create(bundle_dir.join(".manifest.sig.lock")).map_err(|e| e.to_string())?;
    lock.lock().map_err(|e| e.to_string())?;
    let sig_path = bundle_dir.join(SIGNATURE_FILE);
    let mut existing = match fs::read_to_string(&sig_path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    if existing
        .lines()
        .any(|r| r.split_whitespace().next() == Some(key_id))
    {
        return Err(format!("Bundle is already signed by key id `{key_id}`."));
    }
    if !existing.is_empty() && !existing.ends_with('\n') {
        existing.push('\n');
    }
    existing.push_str(&line);
    let res =
        crate::state::write_atomically(&sig_path, existing.as_bytes()).map_err(|e| e.to_string());
    drop(lock);
    res
}

#[cfg(test)]
#[path = "bundle_sign_tests.rs"]
mod tests;
