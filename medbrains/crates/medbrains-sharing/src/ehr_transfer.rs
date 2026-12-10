//! Signed partner hospital EHR transfer protocol (`MB-116..MB-119`).

use std::fmt::Write;

use chrono::{DateTime, Utc};
use medbrains_core::signature::{
    Ed25519Signer, Signature, SignatureAlg, SignatureError, Signer, verify,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[rustfmt::skip]
const SHA256_K: [u32; 64] = [
    0x428a_2f98, 0x7137_4491, 0xb5c0_fbcf, 0xe9b5_dba5, 0x3956_c25b, 0x59f1_11f1, 0x923f_82a4, 0xab1c_5ed5,
    0xd807_aa98, 0x1283_5b01, 0x2431_85be, 0x550c_7dc3, 0x72be_5d74, 0x80de_b1fe, 0x9bdc_06a7, 0xc19b_f174,
    0xe49b_69c1, 0xefbe_4786, 0x0fc1_9dc6, 0x240c_a1cc, 0x2de9_2c6f, 0x4a74_84aa, 0x5cb0_a9dc, 0x76f9_88da,
    0x983e_5152, 0xa831_c66d, 0xb003_27c8, 0xbf59_7fc7, 0xc6e0_0bf3, 0xd5a7_9147, 0x06ca_6351, 0x1429_2967,
    0x27b7_0a85, 0x2e1b_2138, 0x4d2c_6dfc, 0x5338_0d13, 0x650a_7354, 0x766a_0abb, 0x81c2_c92e, 0x9272_2c85,
    0xa2bf_e8a1, 0xa81a_664b, 0xc24b_8b70, 0xc76c_51a3, 0xd192_e819, 0xd699_0624, 0xf40e_3585, 0x106a_a070,
    0x19a4_c116, 0x1e37_6c08, 0x2748_774c, 0x34b0_bcb5, 0x391c_0cb3, 0x4ed8_aa4a, 0x5b9c_ca4f, 0x682e_6ff3,
    0x748f_82ee, 0x78a5_636f, 0x84c8_7814, 0x8cc7_0208, 0x90be_fffa, 0xa450_6ceb, 0xbef9_a3f7, 0xc671_78f2,
];

/// Compresses one 64-byte SHA-256 block into `state`.
fn compress_block(state: &mut [u32; 8], block: &[u8; 64]) {
    let mut sched = [0u32; 64];
    for (slot, word) in sched.iter_mut().take(16).zip(block.as_chunks::<4>().0) {
        *slot = u32::from_be_bytes(*word);
    }
    for i in 16..64 {
        let s0 =
            sched[i - 15].rotate_right(7) ^ sched[i - 15].rotate_right(18) ^ (sched[i - 15] >> 3);
        let s1 =
            sched[i - 2].rotate_right(17) ^ sched[i - 2].rotate_right(19) ^ (sched[i - 2] >> 10);
        sched[i] = sched[i - 16]
            .wrapping_add(s0)
            .wrapping_add(sched[i - 7])
            .wrapping_add(s1);
    }
    let [
        mut v0,
        mut v1,
        mut v2,
        mut v3,
        mut v4,
        mut v5,
        mut v6,
        mut v7,
    ] = *state;
    for i in 0..64 {
        let s1 = v4.rotate_right(6) ^ v4.rotate_right(11) ^ v4.rotate_right(25);
        let t1 = v7.wrapping_add(s1).wrapping_add((v4 & v5) ^ ((!v4) & v6));
        let t1 = t1.wrapping_add(SHA256_K[i]).wrapping_add(sched[i]);
        let s0 = v0.rotate_right(2) ^ v0.rotate_right(13) ^ v0.rotate_right(22);
        let t2 = s0.wrapping_add((v0 & v1) ^ (v0 & v2) ^ (v1 & v2));
        (v7, v6, v5, v4) = (v6, v5, v4, v3.wrapping_add(t1));
        (v3, v2, v1, v0) = (v2, v1, v0, t1.wrapping_add(t2));
    }
    for (dst, add) in state.iter_mut().zip([v0, v1, v2, v3, v4, v5, v6, v7]) {
        *dst = dst.wrapping_add(add);
    }
}

/// Computes lowercase hex SHA-256 (FIPS 180-4) without extra crate dependencies.
pub fn sha256_hex(data: &[u8]) -> String {
    #[rustfmt::skip]
    let mut state = [
        0x6a09_e667, 0xbb67_ae85, 0x3c6e_f372, 0xa54f_f53a,
        0x510e_527f, 0x9b05_688c, 0x1f83_d9ab, 0x5be0_cd19,
    ];
    let mut msg = data.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    let bits = u64::try_from(data.len()).unwrap_or(0).wrapping_mul(8);
    msg.extend_from_slice(&bits.to_be_bytes());
    for block in msg.as_chunks::<64>().0 {
        compress_block(&mut state, block);
    }
    state
        .into_iter()
        .fold(String::with_capacity(64), |mut acc, w| {
            let _ = write!(acc, "{w:08x}");
            acc
        })
}

/// Decodes a 64-character hex string into a 32-byte Ed25519 public key.
fn decode_hex_32(hex: &str) -> Option<[u8; 32]> {
    if hex.len() != 64 || !hex.is_ascii() {
        return None;
    }
    let mut out = [0u8; 32];
    for (idx, slot) in out.iter_mut().enumerate() {
        *slot = u8::from_str_radix(&hex[idx * 2..idx * 2 + 2], 16).ok()?;
    }
    Some(out)
}

/// Constant-time byte slice equality for digest checks.
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Registered partner hospital identity and Ed25519 transport key (`MB-116`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PartnerHospitalKey {
    pub hospital_id: Uuid,
    pub iroh_node_id: String,
    pub verifying_key_hex: String,
    pub relay_url: String,
    pub revoked_at: Option<DateTime<Utc>>,
    pub pq_hybrid_ready: bool,
}

impl PartnerHospitalKey {
    /// Returns true when the partner key is not revoked at `now`.
    pub fn is_active_at(&self, now: DateTime<Utc>) -> bool {
        self.revoked_at.is_none_or(|revoked| now < revoked)
    }
}

/// Signed cross-hospital FHIR bundle transfer envelope (`MB-117`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignedTransferEnvelope {
    pub transfer_id: Uuid,
    pub sender_hospital_id: Uuid,
    pub recipient_hospital_id: Uuid,
    pub bundle_sha256: String,
    pub timestamp: DateTime<Utc>,
    pub nonce: String,
    pub signature: Vec<u8>,
}

impl SignedTransferEnvelope {
    /// Builds the canonical domain-separated payload covered by the Ed25519 signature.
    pub fn signing_payload(&self) -> Vec<u8> {
        let digest = self.bundle_sha256.to_ascii_lowercase();
        let (secs, nanos) = (
            self.timestamp.timestamp(),
            self.timestamp.timestamp_subsec_nanos(),
        );
        format!(
            "medbrains.ehr-transfer.v1\n{}\n{}\n{}\n{digest}\n{secs}.{nanos}\n{}",
            self.transfer_id, self.sender_hospital_id, self.recipient_hospital_id, self.nonce
        )
        .into_bytes()
    }
}

/// Verified provenance metadata carried by receiving inbox actions (`MB-119`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferProvenance {
    pub source_hospital_id: Uuid,
    pub verified_at: DateTime<Utc>,
    pub bundle_sha256: String,
}

/// Explicit reason an inbound transfer envelope failed verification (`MB-118`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransferRejectReason {
    UnknownPartner,
    PartnerRevoked,
    RecipientMismatch,
    EmptyNonce,
    DigestMismatch,
    InvalidSignature,
}

/// Fail-closed verification verdict for an inbound partner EHR transfer (`MB-118`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransferDecision {
    Accept(TransferProvenance),
    Reject(TransferRejectReason),
    Unknown(String),
}

/// Receiving-hospital inbox action with provenance metadata (`MB-119`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransferInboxAction {
    AcceptAndImport(TransferProvenance),
    RejectWithReason {
        reason: TransferRejectReason,
        provenance: TransferProvenance,
    },
    Quarantine {
        reason: String,
        provenance: TransferProvenance,
    },
}

/// Signs a FHIR bundle transfer envelope with the sending hospital's Ed25519 key.
pub fn sign_transfer_envelope(
    transfer_id: Uuid,
    sender_hospital_id: Uuid,
    recipient_hospital_id: Uuid,
    fhir_bundle_bytes: &[u8],
    timestamp: DateTime<Utc>,
    nonce: String,
    signer: &Ed25519Signer,
) -> Result<SignedTransferEnvelope, SignatureError> {
    let mut env = SignedTransferEnvelope {
        transfer_id,
        sender_hospital_id,
        recipient_hospital_id,
        bundle_sha256: sha256_hex(fhir_bundle_bytes),
        timestamp,
        nonce,
        signature: Vec::new(),
    };
    env.signature = signer.sign(&env.signing_payload())?.bytes;
    Ok(env)
}

/// Verifies partner registration, active status, SHA-256 digest, and Ed25519 signature.
pub fn verify_transfer_envelope(
    envelope: &SignedTransferEnvelope,
    fhir_bundle_bytes: &[u8],
    expected_recipient_id: Uuid,
    partner: Result<Option<&PartnerHospitalKey>, &str>,
    now: DateTime<Utc>,
) -> TransferDecision {
    let key = match partner {
        Err(err) => return TransferDecision::Unknown(err.to_owned()),
        Ok(None) => return TransferDecision::Reject(TransferRejectReason::UnknownPartner),
        Ok(Some(k)) => k,
    };
    if key.hospital_id != envelope.sender_hospital_id {
        return TransferDecision::Reject(TransferRejectReason::UnknownPartner);
    }
    if !key.is_active_at(now) {
        return TransferDecision::Reject(TransferRejectReason::PartnerRevoked);
    }
    if envelope.recipient_hospital_id != expected_recipient_id {
        return TransferDecision::Reject(TransferRejectReason::RecipientMismatch);
    }
    if envelope.nonce.trim().is_empty() {
        return TransferDecision::Reject(TransferRejectReason::EmptyNonce);
    }
    let computed = sha256_hex(fhir_bundle_bytes);
    let expected = envelope.bundle_sha256.to_ascii_lowercase();
    if !constant_time_eq(computed.as_bytes(), expected.as_bytes()) {
        return TransferDecision::Reject(TransferRejectReason::DigestMismatch);
    }
    let Some(pubkey) = decode_hex_32(&key.verifying_key_hex) else {
        return TransferDecision::Unknown("malformed partner verifying key".to_owned());
    };
    let sig = Signature {
        alg: SignatureAlg::Ed25519,
        bytes: envelope.signature.clone(),
    };
    if verify(&sig, &pubkey, &envelope.signing_payload()).is_err() {
        return TransferDecision::Reject(TransferRejectReason::InvalidSignature);
    }
    TransferDecision::Accept(TransferProvenance {
        source_hospital_id: key.hospital_id,
        verified_at: now,
        bundle_sha256: computed,
    })
}

/// Maps a fail-closed transfer decision into a receiving hospital inbox action.
pub fn to_inbox_action(
    decision: TransferDecision,
    source_hospital_id: Uuid,
    bundle_sha256: String,
    verified_at: DateTime<Utc>,
) -> TransferInboxAction {
    let provenance = TransferProvenance {
        source_hospital_id,
        verified_at,
        bundle_sha256,
    };
    match decision {
        TransferDecision::Accept(provenance) => TransferInboxAction::AcceptAndImport(provenance),
        TransferDecision::Reject(reason) => {
            TransferInboxAction::RejectWithReason { reason, provenance }
        }
        TransferDecision::Unknown(reason) => TransferInboxAction::Quarantine { reason, provenance },
    }
}

#[cfg(test)]
#[path = "ehr_transfer_tests.rs"]
mod tests;
