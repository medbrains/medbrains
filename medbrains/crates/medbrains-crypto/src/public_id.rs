//! Stateless, authenticated, tenant-and-type-scoped opaque public IDs.
//!
//! Converts internal 128-bit PostgreSQL UUIDs into prefixed browser-facing
//! identifiers such as `pat_<token>` or `enc_<token>` without adding DB
//! columns or lookup tables:
//!
//! 1. Per-`(version, tenant_id, prefix)` 256-bit subkeys are derived with HKDF-SHA256.
//! 2. A 4-round balanced Feistel PRP over `BLAKE2b-512` encrypts the 16-byte
//!    UUID into a 16-byte opaque ciphertext (exact 1-to-1 bijection).
//! 3. A 16-byte (128-bit) keyed `BLAKE2b-512` MAC authenticates version, tenant,
//!    entity prefix, and ciphertext in constant time (256-bit subkeys provide
//!    128-bit post-quantum Grover key-recovery security; the 128-bit MAC tag
//!    provides 128-bit classical forgery resistance against online guessing).
//! 4. Payload `[version(1) || ciphertext(16) || mac(16)]` is URL-safe base64
//!    encoded without padding.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use blake2::{Blake2b512, Digest};
use hkdf::Hkdf;
use sha2::Sha256;

use crate::CryptoError;

const MIN_SECRET_LEN: usize = 32;
const FEISTEL_ROUNDS: u8 = 4;
const MAC_LEN: usize = 16;
const PAYLOAD_LEN: usize = 1 + 16 + MAC_LEN;

/// Canonical browser-facing prefix for each domain entity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum EntityKind {
    Patient,
    Encounter,
    Admission,
    Invoice,
    Prescription,
    LabOrder,
    Crossmatch,
    Document,
    User,
    Appointment,
    Referral,
    Claim,
}

impl EntityKind {
    /// Short lowercase prefix embedded in every opaque ID of this kind.
    #[must_use]
    pub const fn prefix(self) -> &'static str {
        match self {
            Self::Patient => "pat",
            Self::Encounter => "enc",
            Self::Admission => "adm",
            Self::Invoice => "inv",
            Self::Prescription => "rx",
            Self::LabOrder => "lab",
            Self::Crossmatch => "xm",
            Self::Document => "doc",
            Self::User => "usr",
            Self::Appointment => "apt",
            Self::Referral => "ref",
            Self::Claim => "clm",
        }
    }
}

/// Versioned root key ring enabling zero-downtime key rotation without
/// invalidating existing browser bookmarks or printed QR codes.
#[derive(Clone)]
pub struct PublicIdKeyRing {
    active_version: u8,
    keys: Vec<(u8, [u8; 32])>,
}

impl std::fmt::Debug for PublicIdKeyRing {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PublicIdKeyRing")
            .field("active_version", &self.active_version)
            .field("key_count", &self.keys.len())
            .finish()
    }
}

impl PublicIdKeyRing {
    /// Create a key ring with a single active key derived from `secret`.
    pub fn from_secret(active_version: u8, secret: &[u8]) -> Result<Self, CryptoError> {
        Ok(Self {
            active_version,
            keys: vec![(active_version, derive_root_key(active_version, secret)?)],
        })
    }

    /// Register a retired key version so previously emitted IDs continue to decode.
    pub fn with_retired_secret(mut self, version: u8, secret: &[u8]) -> Result<Self, CryptoError> {
        if self.keys.iter().any(|(v, _)| *v == version) {
            return Err(CryptoError::InvalidKey);
        }
        self.keys.push((version, derive_root_key(version, secret)?));
        Ok(self)
    }

    /// Look up the 32-byte root key for an encoded key version.
    fn key_for(&self, version: u8) -> Result<&[u8; 32], CryptoError> {
        self.keys
            .iter()
            .find(|(v, _)| *v == version)
            .map(|(_, k)| k)
            .ok_or(CryptoError::Verify)
    }
}

/// Stateless encoder/decoder for opaque browser-facing entity identifiers.
#[derive(Debug, Clone)]
pub struct PublicIdCodec {
    ring: PublicIdKeyRing,
}

impl PublicIdCodec {
    /// Construct a codec backed by `ring`.
    #[must_use]
    pub const fn new(ring: PublicIdKeyRing) -> Self {
        Self { ring }
    }

    /// Encode a 16-byte DB UUID into a tenant- and type-scoped opaque ID (`<prefix>_<token>`).
    pub fn encode(
        &self,
        tenant_id: [u8; 16],
        kind: EntityKind,
        raw_id: [u8; 16],
    ) -> Result<String, CryptoError> {
        let ver = self.ring.active_version;
        let root_key = self.ring.key_for(ver)?;
        let (k_prp, k_mac) = derive_subkeys(root_key, ver, &tenant_id, kind.prefix())?;
        let ct = feistel_encrypt(&k_prp, raw_id);
        let mac = compute_mac(&k_mac, ver, &tenant_id, kind.prefix(), &ct);
        let mut payload = [0u8; PAYLOAD_LEN];
        payload[0] = ver;
        payload[1..17].copy_from_slice(&ct);
        payload[17..33].copy_from_slice(&mac);
        Ok(format!(
            "{}_{}",
            kind.prefix(),
            URL_SAFE_NO_PAD.encode(payload)
        ))
    }

    /// Decode and verify an opaque ID, rejecting wrong prefix, tenant, or tampered tokens.
    pub fn decode(
        &self,
        tenant_id: [u8; 16],
        kind: EntityKind,
        encoded: &str,
    ) -> Result<[u8; 16], CryptoError> {
        let body = encoded
            .strip_prefix(kind.prefix())
            .and_then(|s| s.strip_prefix('_'))
            .ok_or(CryptoError::Verify)?;
        let bytes = URL_SAFE_NO_PAD
            .decode(body)
            .map_err(|_| CryptoError::Encoding)?;
        if bytes.len() != PAYLOAD_LEN {
            return Err(CryptoError::Verify);
        }
        let ver = bytes[0];
        let mut ct = [0u8; 16];
        let mut got_mac = [0u8; MAC_LEN];
        ct.copy_from_slice(&bytes[1..17]);
        got_mac.copy_from_slice(&bytes[17..33]);

        let root_key = self.ring.key_for(ver)?;
        let (k_prp, k_mac) = derive_subkeys(root_key, ver, &tenant_id, kind.prefix())?;
        let expected_mac = compute_mac(&k_mac, ver, &tenant_id, kind.prefix(), &ct);
        if !ct_eq_16(&got_mac, &expected_mac) {
            return Err(CryptoError::Verify);
        }
        Ok(feistel_decrypt(&k_prp, ct))
    }
}

/// Derive a 32-byte version-bound root key from secret material.
fn derive_root_key(version: u8, secret: &[u8]) -> Result<[u8; 32], CryptoError> {
    if secret.len() < MIN_SECRET_LEN {
        return Err(CryptoError::InvalidKey);
    }
    let hk = Hkdf::<Sha256>::new(Some(b"medbrains:public-id:root:v1"), secret);
    let mut out = [0u8; 32];
    hk.expand(&[version], &mut out)
        .map_err(|_| CryptoError::InvalidKey)?;
    Ok(out)
}

/// Derive distinct 32-byte Feistel and MAC keys scoped to version, tenant, and entity prefix.
fn derive_subkeys(
    root_key: &[u8; 32],
    version: u8,
    tenant_id: &[u8; 16],
    prefix: &str,
) -> Result<([u8; 32], [u8; 32]), CryptoError> {
    let mut salt = [0u8; 17];
    salt[0] = version;
    salt[1..17].copy_from_slice(tenant_id);
    let hk = Hkdf::<Sha256>::new(Some(&salt), root_key);
    let mut info = Vec::with_capacity(16 + prefix.len());
    info.extend_from_slice(b"medbrains:pubid:");
    info.extend_from_slice(prefix.as_bytes());
    let mut okm = [0u8; 64];
    hk.expand(&info, &mut okm)
        .map_err(|_| CryptoError::InvalidKey)?;
    let (mut k_prp, mut k_mac) = ([0u8; 32], [0u8; 32]);
    k_prp.copy_from_slice(&okm[..32]);
    k_mac.copy_from_slice(&okm[32..]);
    Ok((k_prp, k_mac))
}

/// Single Feistel round PRF using `BLAKE2b-512` truncated to 64 bits.
fn feistel_f(key: &[u8; 32], round: u8, half: [u8; 8]) -> [u8; 8] {
    let mut hasher = Blake2b512::new();
    hasher.update(key);
    hasher.update([round]);
    hasher.update(half);
    let digest = hasher.finalize();
    let mut out = [0u8; 8];
    out.copy_from_slice(&digest[..8]);
    out
}

/// Encrypt a 16-byte UUID via a 4-round balanced Feistel permutation.
fn feistel_encrypt(key: &[u8; 32], input: [u8; 16]) -> [u8; 16] {
    let (mut left, mut right) = ([0u8; 8], [0u8; 8]);
    left.copy_from_slice(&input[..8]);
    right.copy_from_slice(&input[8..]);
    for round in 0..FEISTEL_ROUNDS {
        let mask = feistel_f(key, round, right);
        let next_right = std::array::from_fn(|i| left[i] ^ mask[i]);
        left = right;
        right = next_right;
    }
    let mut out = [0u8; 16];
    out[..8].copy_from_slice(&left);
    out[8..].copy_from_slice(&right);
    out
}

/// Invert the 4-round balanced Feistel permutation back to the 16-byte UUID.
fn feistel_decrypt(key: &[u8; 32], input: [u8; 16]) -> [u8; 16] {
    let (mut left, mut right) = ([0u8; 8], [0u8; 8]);
    left.copy_from_slice(&input[..8]);
    right.copy_from_slice(&input[8..]);
    for round in (0..FEISTEL_ROUNDS).rev() {
        let prev_right = left;
        let mask = feistel_f(key, round, prev_right);
        left = std::array::from_fn(|i| right[i] ^ mask[i]);
        right = prev_right;
    }
    let mut out = [0u8; 16];
    out[..8].copy_from_slice(&left);
    out[8..].copy_from_slice(&right);
    out
}

/// Compute a 128-bit keyed `BLAKE2b-512` MAC over version, tenant, prefix, and ciphertext.
fn compute_mac(
    key: &[u8; 32],
    version: u8,
    tenant_id: &[u8; 16],
    prefix: &str,
    ciphertext: &[u8; 16],
) -> [u8; MAC_LEN] {
    let mut hasher = Blake2b512::new();
    hasher.update(key);
    hasher.update([version]);
    hasher.update(tenant_id);
    hasher.update(prefix.as_bytes());
    hasher.update([0u8]);
    hasher.update(ciphertext);
    let digest = hasher.finalize();
    let mut tag = [0u8; MAC_LEN];
    tag.copy_from_slice(&digest[..MAC_LEN]);
    tag
}

/// Constant-time equality check for 16-byte MAC tags.
fn ct_eq_16(a: &[u8; MAC_LEN], b: &[u8; MAC_LEN]) -> bool {
    a.iter()
        .zip(b.iter())
        .fold(0u8, |acc, (x, y)| acc | (x ^ y))
        == 0
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::{EntityKind, PublicIdCodec, PublicIdKeyRing};

    const SECRET_V1: &[u8] = b"medbrains-test-master-secret-v1-0123456789";
    const SECRET_V2: &[u8] = b"medbrains-test-master-secret-v2-9876543210";
    const TENANT_A: [u8; 16] = [0x11; 16];
    const TENANT_B: [u8; 16] = [0x22; 16];
    const SAMPLE_UUID: [u8; 16] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

    #[test]
    fn roundtrip_and_determinism_per_tenant_and_prefix() {
        let codec = PublicIdCodec::new(PublicIdKeyRing::from_secret(1, SECRET_V1).unwrap());
        let id1 = codec
            .encode(TENANT_A, EntityKind::Patient, SAMPLE_UUID)
            .unwrap();
        let id2 = codec
            .encode(TENANT_A, EntityKind::Patient, SAMPLE_UUID)
            .unwrap();
        assert_eq!(id1, id2);
        assert!(id1.starts_with("pat_"));
        assert_eq!(
            codec.decode(TENANT_A, EntityKind::Patient, &id1).unwrap(),
            SAMPLE_UUID
        );
    }

    #[test]
    fn rejects_wrong_prefix_wrong_tenant_and_tampered_bytes() {
        let codec = PublicIdCodec::new(PublicIdKeyRing::from_secret(1, SECRET_V1).unwrap());
        let pat_id = codec
            .encode(TENANT_A, EntityKind::Patient, SAMPLE_UUID)
            .unwrap();

        assert!(
            codec
                .decode(TENANT_A, EntityKind::Encounter, &pat_id)
                .is_err()
        );
        assert!(
            codec
                .decode(TENANT_B, EntityKind::Patient, &pat_id)
                .is_err()
        );

        let mut chars: Vec<char> = pat_id.chars().collect();
        let last = chars.len() - 1;
        chars[last] = if chars[last] == 'A' { 'B' } else { 'A' };
        let tampered: String = chars.into_iter().collect();
        assert!(
            codec
                .decode(TENANT_A, EntityKind::Patient, &tampered)
                .is_err()
        );
    }

    #[test]
    fn supports_zero_downtime_key_rotation() {
        let old_codec = PublicIdCodec::new(PublicIdKeyRing::from_secret(1, SECRET_V1).unwrap());
        let old_id = old_codec
            .encode(TENANT_A, EntityKind::Invoice, SAMPLE_UUID)
            .unwrap();

        let rotated = PublicIdCodec::new(
            PublicIdKeyRing::from_secret(2, SECRET_V2)
                .unwrap()
                .with_retired_secret(1, SECRET_V1)
                .unwrap(),
        );
        assert_eq!(
            rotated
                .decode(TENANT_A, EntityKind::Invoice, &old_id)
                .unwrap(),
            SAMPLE_UUID
        );
        let new_id = rotated
            .encode(TENANT_A, EntityKind::Invoice, SAMPLE_UUID)
            .unwrap();
        assert_ne!(old_id, new_id);
        assert_eq!(
            rotated
                .decode(TENANT_A, EntityKind::Invoice, &new_id)
                .unwrap(),
            SAMPLE_UUID
        );
    }
}
