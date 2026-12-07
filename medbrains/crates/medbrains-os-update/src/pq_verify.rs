//! Hybrid post-quantum (Ed25519 + NIST FIPS 204 ML-DSA-65) OS update verification (`OS-UPDATE-PQ-KEY.md` 3a.1).

use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use aws_lc_rs::signature::{ED25519, ML_DSA_65, UnparsedPublicKey, VerificationAlgorithm};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use ed25519_dalek::VerifyingKey;

use crate::manifest::{MAX_SIGNATURES, load_threshold};

/// Per-algorithm signature policy file beside `threshold` in the trusted keys directory.
pub const POLICY_FILE: &str = "policy";

/// Supported OS update signature algorithms.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyAlg {
    /// RFC 8032 Ed25519 (classical).
    Ed25519,
    /// NIST FIPS 204 ML-DSA-65, pure mode with empty context (post-quantum).
    MlDsa65,
}

impl KeyAlg {
    /// Stable wire/file identifier for this algorithm.
    #[must_use]
    pub const fn id(self) -> &'static str {
        if matches!(self, Self::Ed25519) {
            "ed25519"
        } else {
            "ml-dsa-65"
        }
    }

    /// Parses an algorithm identifier, failing closed (`None`) on any unknown token.
    #[must_use]
    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "ed25519" => Some(Self::Ed25519),
            "ml-dsa-65" => Some(Self::MlDsa65),
            _ => None,
        }
    }
}

/// A trusted public key embedded in this OS image.
#[derive(Debug, Clone)]
pub struct TrustedKey {
    id: String,
    alg: KeyAlg,
    public_key: Vec<u8>,
}

impl TrustedKey {
    /// Parses a `.pub` key file: unprefixed Ed25519 `<base64>` or typed `<alg> <base64>`.
    #[must_use]
    pub fn parse(id: &str, text: &str) -> Option<Self> {
        if id.is_empty() || id.chars().any(char::is_whitespace) {
            return None;
        }
        let mut parts = text.split_whitespace();
        let (alg, b64) = match (parts.next()?, parts.next(), parts.next()) {
            (b64, None, None) => (KeyAlg::Ed25519, b64),
            (alg, Some(b64), None) => (KeyAlg::from_id(alg)?, b64),
            _ => return None,
        };
        let raw = STANDARD.decode(b64).ok()?;
        let want = if alg == KeyAlg::Ed25519 { 32 } else { 1_952 };
        if raw.len() != want || raw.windows(2).all(|p| p[0] == p[1]) {
            return None;
        }
        if alg == KeyAlg::Ed25519 {
            let bytes: [u8; 32] = raw.as_slice().try_into().ok()?;
            VerifyingKey::from_bytes(&bytes).ok()?;
        }
        Some(Self {
            id: id.to_owned(),
            alg,
            public_key: raw,
        })
    }

    /// The signature algorithm this key verifies.
    #[must_use]
    pub const fn alg(&self) -> KeyAlg {
        self.alg
    }

    /// Expected `(public_key_len, signature_len)` and verifier for this algorithm.
    fn verify(&self, message: &[u8], signature_b64: &str) -> bool {
        let Ok(raw) = STANDARD.decode(signature_b64.trim()) else {
            return false;
        };
        let (want, alg): (usize, &'static dyn VerificationAlgorithm) = match self.alg {
            KeyAlg::Ed25519 => (64, &ED25519),
            KeyAlg::MlDsa65 => (3_309, &ML_DSA_65),
        };
        raw.len() == want
            && UnparsedPublicKey::new(alg, &self.public_key)
                .verify(message, &raw)
                .is_ok()
    }
}

/// Per-algorithm signature threshold policy (AND across algorithms).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Policy {
    /// Minimum distinct trusted Ed25519 keys that must sign.
    pub ed25519: usize,
    /// Minimum distinct trusted ML-DSA-65 keys that must sign.
    pub ml_dsa_65: usize,
}

impl Policy {
    /// Builds a per-algorithm policy requiring `ed25519` and `ml_dsa_65` distinct trusted keys.
    #[must_use]
    pub const fn new(ed25519: usize, ml_dsa_65: usize) -> Self {
        Self { ed25519, ml_dsa_65 }
    }

    /// Legacy Ed25519-only policy matching the pre-PQ `threshold` file.
    #[must_use]
    pub fn ed25519_only(threshold: usize) -> Self {
        Self::new(threshold.max(1), 0)
    }

    /// Parses a `policy` file (`<alg> <count>` lines), failing closed on invalid or zero policies.
    ///
    /// # Errors
    /// Returns a refusal message if parsing fails or total required signatures is zero.
    pub fn parse(text: &str) -> Result<Self, String> {
        let (mut ed25519, mut ml_dsa_65, mut seen) = (0usize, 0usize, [false; 2]);
        for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
            let mut p = line.split_whitespace();
            let (Some(a), Some(c), None) = (p.next(), p.next(), p.next()) else {
                return Err("Update policy cannot be read.".to_owned());
            };
            let alg = KeyAlg::from_id(a).ok_or_else(|| format!("Unknown algorithm '{a}'."))?;
            let n = c.parse::<usize>().map_err(|_| "Bad policy count.")?;
            let (slot, target) = if alg == KeyAlg::Ed25519 {
                (&mut seen[0], &mut ed25519)
            } else {
                (&mut seen[1], &mut ml_dsa_65)
            };
            if std::mem::replace(slot, true) {
                return Err("Duplicate algorithm in update policy.".to_owned());
            }
            *target = n;
        }
        if ed25519.saturating_add(ml_dsa_65) == 0 {
            return Err("Update policy requires at least one signature.".to_owned());
        }
        Ok(Self { ed25519, ml_dsa_65 })
    }
}

/// Loads `dir/policy`, falling back to `dir/threshold` only when `policy` is absent.
///
/// # Errors
/// Returns a refusal message if `policy` exists (or cannot be read) and fails to parse.
pub fn load_policy(dir: &Path) -> Result<Policy, String> {
    match fs::read_to_string(dir.join(POLICY_FILE)) {
        Ok(text) => Policy::parse(&text),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Policy::ed25519_only(load_threshold(dir))),
        Err(_) => Err("Update policy cannot be read.".to_owned()),
    }
}

/// Verifies `manifest` signatures against `keys` and an AND `policy`; any invalid trusted line refuses.
///
/// # Errors
/// Returns a refusal message if keys are empty, any trusted key line is invalid, or policy is unmet.
pub fn verify_with_policy(
    manifest: &[u8],
    signatures: &str,
    keys: &[TrustedKey],
    policy: Policy,
) -> Result<Vec<String>, String> {
    if keys.is_empty() || policy.ed25519.saturating_add(policy.ml_dsa_65) == 0 {
        return Err("This machine holds no usable key or policy to check updates.".to_owned());
    }
    let lines: Vec<&str> = signatures
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    if lines.len() > MAX_SIGNATURES {
        return Err("Too many signature lines.".to_owned());
    }
    let (mut signed_by, mut ed_ok, mut pq_ok) = (Vec::new(), 0usize, 0usize);
    for line in lines {
        let (id, sig_text) = line.split_once(' ').unwrap_or((line, ""));
        let Some(key) = keys.iter().find(|k| k.id == id) else {
            continue;
        };
        if !key.verify(manifest, sig_text) {
            return Err(format!(
                "Invalid {} signature from '{}'.",
                key.alg.id(),
                key.id
            ));
        }
        if !signed_by.contains(&key.id) {
            signed_by.push(key.id.clone());
            if key.alg == KeyAlg::Ed25519 {
                ed_ok += 1;
            } else {
                pq_ok += 1;
            }
        }
    }
    if signed_by.is_empty() {
        return Err("This update is not signed by a key this machine trusts.".to_owned());
    }
    let (need_ed, need_pq) = (policy.ed25519, policy.ml_dsa_65);
    if ed_ok < need_ed || pq_ok < need_pq {
        return Err(format!(
            "Signature policy unmet: ed25519 {ed_ok}/{need_ed}, ml-dsa-65 {pq_ok}/{need_pq}."
        ));
    }
    Ok(signed_by)
}

#[cfg(test)]
#[path = "pq_verify_tests.rs"]
mod tests;
