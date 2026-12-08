//! Post-quantum hybrid `.mblease` v2 builder and offline verifier (CP-1c).

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use medbrains_core::signature::{
    Ed25519Signer, MlDsa65Signer, Signature, SignatureAlg, Signer, verify,
};

pub use crate::lease_types::{
    BrickEntitlement, BrickState, HYBRID_SIG_ALG, HybridLeaseSignatures, LEASE_FORMAT_VERSION,
    LeaseError, LeasePayload, LeaseStatus, LeaseVerifyKey, LeaseWatermark, SignedLease,
};

/// Domain-separation prefix mixed into every `.mblease` v2 signature input.
const LEASE_DOMAIN_PREFIX: &[u8] = b"medbrains-mblease-v2\0";
/// Seconds in one calendar day for grace-window calculations.
const SECS_PER_DAY: u64 = 86_400;

/// Serializes `payload` deterministically with the `.mblease` v2 domain-separation prefix.
fn canonical_signing_input(payload: &LeasePayload) -> Result<Vec<u8>, LeaseError> {
    if payload.format != LEASE_FORMAT_VERSION {
        return Err(LeaseError::UnsupportedFormat(payload.format));
    }
    if payload.lease_id.trim().is_empty()
        || payload.hospital_id.trim().is_empty()
        || payload.machine_fingerprint_sha384.trim().is_empty()
    {
        return Err(LeaseError::InvalidPayload("required identifier missing"));
    }
    if payload.valid_until_unix <= payload.issued_at_unix {
        return Err(LeaseError::InvalidPayload(
            "valid_until must exceed issued_at",
        ));
    }
    let body = serde_json::to_vec(payload).map_err(|e| LeaseError::SigningFailed(e.to_string()))?;
    let mut msg = Vec::with_capacity(LEASE_DOMAIN_PREFIX.len() + body.len());
    msg.extend_from_slice(LEASE_DOMAIN_PREFIX);
    msg.extend_from_slice(&body);
    Ok(msg)
}

/// Signs `payload` with BOTH Ed25519 and FIPS 204 ML-DSA-65, running a self-verify check.
///
/// # Errors
/// Returns [`LeaseError`] if payload validation, signing, or round-trip verification fails.
pub fn sign_lease(
    payload: LeasePayload,
    ed_signer: &Ed25519Signer,
    pq_signer: &MlDsa65Signer,
    key_ver: u32,
) -> Result<SignedLease, LeaseError> {
    let msg = canonical_signing_input(&payload)?;
    let ed_sig = ed_signer
        .sign(&msg)
        .map_err(|e| LeaseError::SigningFailed(e.to_string()))?;
    let pq_sig = pq_signer
        .sign(&msg)
        .map_err(|e| LeaseError::SigningFailed(e.to_string()))?;
    let signed = SignedLease {
        payload,
        signatures: HybridLeaseSignatures {
            sig_alg: HYBRID_SIG_ALG.to_owned(),
            key_ver,
            ed25519_b64: B64.encode(&ed_sig.bytes),
            ml_dsa_65_b64: B64.encode(&pq_sig.bytes),
        },
    };
    let vk = LeaseVerifyKey {
        key_ver,
        ed25519_pub: ed_signer.public_key().to_vec(),
        ml_dsa_65_pub: pq_signer.public_key().to_vec(),
    };
    let wm = LeaseWatermark::default();
    let _ = verify_lease(&signed, &vk, &wm, signed.payload.issued_at_unix)?;
    Ok(signed)
}

/// Decodes and verifies both Ed25519 and ML-DSA-65 signatures against `vk` and `msg`.
fn verify_hybrid_signatures(
    signed: &SignedLease,
    vk: &LeaseVerifyKey,
    msg: &[u8],
) -> Result<(), LeaseError> {
    let ed_bytes = B64
        .decode(&signed.signatures.ed25519_b64)
        .map_err(|_| LeaseError::InvalidEncoding)?;
    let pq_bytes = B64
        .decode(&signed.signatures.ml_dsa_65_b64)
        .map_err(|_| LeaseError::InvalidEncoding)?;
    let ed_sig = Signature {
        alg: SignatureAlg::Ed25519,
        bytes: ed_bytes,
    };
    let pq_sig = Signature {
        alg: SignatureAlg::MlDsa65,
        bytes: pq_bytes,
    };
    verify(&ed_sig, &vk.ed25519_pub, msg).map_err(|_| LeaseError::Ed25519Mismatch)?;
    verify(&pq_sig, &vk.ml_dsa_65_pub, msg).map_err(|_| LeaseError::MlDsa65Mismatch)
}

/// Verifies BOTH hybrid PQ signatures, anti-rollback watermarks, and clock-skew-safe status.
///
/// # Errors
/// Returns [`LeaseError`] if either signature fails, format/alg is unknown, or rollback detected.
pub fn verify_lease(
    signed: &SignedLease,
    vk: &LeaseVerifyKey,
    wm: &LeaseWatermark,
    now_unix: u64,
) -> Result<LeaseStatus, LeaseError> {
    if signed.signatures.sig_alg != HYBRID_SIG_ALG {
        return Err(LeaseError::UnsupportedAlgorithm(
            signed.signatures.sig_alg.clone(),
        ));
    }
    if signed.signatures.key_ver != vk.key_ver {
        return Err(LeaseError::InvalidPayload("key version mismatch"));
    }
    let msg = canonical_signing_input(&signed.payload)?;
    verify_hybrid_signatures(signed, vk, &msg)?;
    if signed.payload.lease_seq < wm.min_lease_seq {
        return Err(LeaseError::SequenceRollback {
            got: signed.payload.lease_seq,
            min: wm.min_lease_seq,
        });
    }
    if signed.payload.revocation_epoch < wm.min_revocation_epoch {
        return Err(LeaseError::RevocationRollback {
            got: signed.payload.revocation_epoch,
            min: wm.min_revocation_epoch,
        });
    }
    let effective_now = now_unix.max(wm.max_observed_unix);
    if effective_now <= signed.payload.valid_until_unix {
        return Ok(LeaseStatus::Active);
    }
    let grace_end = signed
        .payload
        .valid_until_unix
        .saturating_add(u64::from(signed.payload.grace_days).saturating_mul(SECS_PER_DAY));
    if effective_now <= grace_end {
        Ok(LeaseStatus::Grace {
            expires_at_unix: grace_end,
        })
    } else {
        Ok(LeaseStatus::Expired)
    }
}

/// Checks whether a request (`is_write = false` for GET/HEAD/OPTIONS/print) is permitted on `brick`.
///
/// # Errors
/// Returns [`LeaseError::BrickArchived`] for writes to `ReadOnlyArchive`, or `BrickDisabled`.
pub fn check_brick_access(
    payload: &LeasePayload,
    brick_id: &str,
    is_write: bool,
) -> Result<(), LeaseError> {
    let state = payload
        .bricks
        .get(brick_id)
        .map_or(BrickState::Disabled, |b| b.state);
    match state {
        BrickState::Enabled | BrickState::Provisioning => Ok(()),
        BrickState::ReadOnlyArchive if !is_write => Ok(()),
        BrickState::ReadOnlyArchive => Err(LeaseError::BrickArchived(brick_id.to_owned())),
        BrickState::Disabled => Err(LeaseError::BrickDisabled(brick_id.to_owned())),
    }
}
