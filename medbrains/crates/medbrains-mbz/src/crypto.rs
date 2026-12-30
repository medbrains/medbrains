//! `aws-lc-rs` `AES-256-GCM` per-chunk AEAD and domain-separated SHA-256 Merkle primitives for `.mbz`.

use aws_lc_rs::aead::{AES_256_GCM, Aad, LessSafeKey, Nonce, UnboundKey};
use aws_lc_rs::rand::{SecureRandom, SystemRandom};
use sha2::{Digest, Sha256};

use crate::{MBZ_MAGIC, MbzError};

/// Byte length of an `AES-256-GCM` random nonce prepended to every sealed chunk.
pub const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 16;

/// Per-tenant / per-study `AES-256-GCM` key and AAD binding context for `.mbz` chunks.
#[derive(Debug, Clone)]
pub struct MbzSecurity {
    /// 256-bit data encryption key (wrapped by tenant KMS / HSM).
    pub key: [u8; 32],
    /// Tenant identifier bound into every chunk AAD to prevent cross-tenant replay.
    pub tenant_id: String,
    /// Study identifier bound into every chunk AAD to prevent cross-study splicing.
    pub study_id: String,
}

/// Compute a 32-byte SHA-256 digest of `data`.
#[must_use]
pub fn sha256(data: &[u8]) -> [u8; 32] {
    Sha256::digest(data).into()
}

/// Compute a domain-separated SHA-256 Merkle root over chunk digests committing to `leaves.len()`.
///
/// Uses RFC 6962-style leaf (`0x00`) and interior (`0x01`) prefixes, promotes an odd trailing node
/// without duplicating it, and binds `leaves.len()` in the final root digest (`0x02`) so distinct
/// lists (e.g. `[A, B, C]` vs `[A, B, C, C]` or `[A, B]` vs `[H(A||B)]`) cannot collide.
#[must_use]
pub fn merkle_root(leaves: &[[u8; 32]]) -> [u8; 32] {
    if leaves.is_empty() {
        return [0u8; 32];
    }
    let mut layer: Vec<[u8; 32]> = leaves
        .iter()
        .map(|leaf| {
            let mut h = Sha256::new();
            h.update([0x00]);
            h.update(leaf);
            h.finalize().into()
        })
        .collect();
    while layer.len() > 1 {
        layer = layer
            .chunks(2)
            .map(|pair| match pair {
                [left, right] => {
                    let mut h = Sha256::new();
                    h.update([0x01]);
                    h.update(left);
                    h.update(right);
                    h.finalize().into()
                }
                [only] => *only,
                _ => [0u8; 32],
            })
            .collect();
    }
    let mut root = Sha256::new();
    root.update([0x02]);
    root.update((leaves.len() as u64).to_le_bytes());
    root.update(layer[0]);
    root.finalize().into()
}

/// Derive deterministic chunk AAD binding tenant, study, chunk index, error bound, and geometry.
#[must_use]
pub fn chunk_aad(
    sec: &MbzSecurity,
    chunk_idx: u32,
    max_error: u8,
    width: u32,
    height: u32,
) -> [u8; 32] {
    let mut hsh = Sha256::new();
    hsh.update(MBZ_MAGIC);
    hsh.update((sec.tenant_id.len() as u64).to_le_bytes());
    hsh.update(sec.tenant_id.as_bytes());
    hsh.update((sec.study_id.len() as u64).to_le_bytes());
    hsh.update(sec.study_id.as_bytes());
    hsh.update(chunk_idx.to_le_bytes());
    hsh.update([max_error]);
    hsh.update(width.to_le_bytes());
    hsh.update(height.to_le_bytes());
    hsh.finalize().into()
}

/// Build an `AES-256-GCM` key from raw 32-byte key material.
fn aead_key(raw: &[u8; 32]) -> Result<LessSafeKey, MbzError> {
    UnboundKey::new(&AES_256_GCM, raw)
        .map(LessSafeKey::new)
        .map_err(|_| MbzError::AuthFailed("invalid aes-256-gcm key"))
}

/// Seal one chunk payload with `AES-256-GCM` (`[12B CSPRNG nonce || ciphertext || 16B tag]`).
pub fn seal_chunk(plain: &[u8], sec: &MbzSecurity, aad: &[u8; 32]) -> Result<Vec<u8>, MbzError> {
    let key = aead_key(&sec.key)?;
    let mut nonce = [0u8; NONCE_LEN];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| MbzError::AuthFailed("csprng failure"))?;
    let mut buf = plain.to_vec();
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce),
        Aad::from(aad),
        &mut buf,
    )
    .map_err(|_| MbzError::AuthFailed("aead seal failed"))?;
    let mut out = Vec::with_capacity(NONCE_LEN + buf.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&buf);
    Ok(out)
}

/// Open and authenticate one `AES-256-GCM` chunk payload verifying nonce, ciphertext, tag, and AAD.
pub fn open_chunk(sealed: &[u8], sec: &MbzSecurity, aad: &[u8; 32]) -> Result<Vec<u8>, MbzError> {
    if sealed.len() < NONCE_LEN + TAG_LEN {
        return Err(MbzError::AuthFailed("truncated aead chunk"));
    }
    let nonce = Nonce::try_assume_unique_for_key(&sealed[..NONCE_LEN])
        .map_err(|_| MbzError::AuthFailed("invalid nonce"))?;
    let mut buf = sealed[NONCE_LEN..].to_vec();
    aead_key(&sec.key)?
        .open_in_place(nonce, Aad::from(aad), &mut buf)
        .map(|plain| plain.to_vec())
        .map_err(|_| MbzError::AuthFailed("aead tag or aad mismatch"))
}
