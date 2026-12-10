//! Signed partner hospital EHR transfer protocol (`MB-116..MB-119`).

use std::collections::{HashSet, VecDeque};
use std::fmt::Write;

use chrono::{DateTime, Duration, Utc};
use medbrains_core::signature::{
    Ed25519Signer, Signature, SignatureAlg, SignatureError, Signer, verify,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Default maximum allowed clock skew for signed transfer envelopes (±5 minutes).
pub const DEFAULT_MAX_SKEW_SECS: i64 = 300;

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
    let mut s = [0u32; 64];
    for (dst, w) in s.iter_mut().take(16).zip(block.as_chunks::<4>().0) {
        *dst = u32::from_be_bytes(*w);
    }
    for i in 16..64 {
        let s0 = s[i - 15].rotate_right(7) ^ s[i - 15].rotate_right(18) ^ (s[i - 15] >> 3);
        let s1 = s[i - 2].rotate_right(17) ^ s[i - 2].rotate_right(19) ^ (s[i - 2] >> 10);
        s[i] = s[i - 16]
            .wrapping_add(s0)
            .wrapping_add(s[i - 7].wrapping_add(s1));
    }
    let mut v = *state;
    for i in 0..64 {
        let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
        let t1 = v[7]
            .wrapping_add(s1)
            .wrapping_add((v[4] & v[5]) ^ ((!v[4]) & v[6]));
        let t1 = t1.wrapping_add(SHA256_K[i]).wrapping_add(s[i]);
        let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
        let t2 = s0.wrapping_add((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
        v.rotate_right(1);
        v[4] = v[4].wrapping_add(t1);
        v[0] = t1.wrapping_add(t2);
    }
    for (dst, add) in state.iter_mut().zip(v) {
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
    msg.resize(msg.len() + (56usize.wrapping_sub(msg.len()) % 64), 0);
    let bits = u64::try_from(data.len()).unwrap_or(0).wrapping_mul(8);
    msg.extend_from_slice(&bits.to_be_bytes());
    for block in msg.as_chunks::<64>().0 {
        compress_block(&mut state, block);
    }
    let mut out = String::with_capacity(64);
    for w in state {
        let _ = write!(out, "{w:08x}");
    }
    out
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

/// Bounded FIFO tracker rejecting replayed `(sender_hospital_id, nonce)` pairs (`MB-118`).
#[derive(Debug, Default)]
pub struct NonceReplayCache {
    cap: usize,
    seen: HashSet<(Uuid, String)>,
    order: VecDeque<(Uuid, String)>,
}

impl NonceReplayCache {
    /// Creates a replay cache holding at most `cap` verified nonces.
    pub fn new(cap: usize) -> Self {
        Self {
            cap,
            ..Self::default()
        }
    }

    /// Returns true when `(sender, nonce)` was already accepted.
    pub fn contains(&self, sender: Uuid, nonce: &str) -> bool {
        self.seen.contains(&(sender, nonce.to_owned()))
    }

    /// Records a verified `(sender, nonce)`, evicting the oldest entry at capacity.
    pub fn record(&mut self, sender: Uuid, nonce: String) {
        let key = (sender, nonce);
        if self.cap == 0 || !self.seen.insert(key.clone()) {
            return;
        }
        if self.order.len() >= self.cap
            && let Some(old) = self.order.pop_front()
        {
            self.seen.remove(&old);
        }
        self.order.push_back(key);
    }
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
        let d = self.bundle_sha256.to_ascii_lowercase();
        let (s, ns) = (
            self.timestamp.timestamp(),
            self.timestamp.timestamp_subsec_nanos(),
        );
        format!(
            "medbrains.ehr-transfer.v1\n{}\n{}\n{}\n{d}\n{s}.{ns}\n{}",
            self.transfer_id, self.sender_hospital_id, self.recipient_hospital_id, self.nonce
        )
        .into_bytes()
    }
}

/// Verified provenance metadata minted solely by `verify_transfer_envelope` (`MB-119`).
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
    StaleTimestamp,
    ReplayedNonce,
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

/// Receiving-hospital inbox action; verified provenance exists only on accept (`MB-119`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum TransferInboxAction {
    AcceptAndImport(TransferProvenance),
    RejectWithReason(TransferRejectReason, Uuid),
    Quarantine(String, Uuid),
}

/// Signs a FHIR bundle transfer envelope with the sending hospital's Ed25519 key.
pub fn sign_transfer_envelope(
    id: Uuid,
    sender: Uuid,
    rcpt: Uuid,
    bundle: &[u8],
    timestamp: DateTime<Utc>,
    nonce: String,
    signer: &Ed25519Signer,
) -> Result<SignedTransferEnvelope, SignatureError> {
    let mut env = SignedTransferEnvelope {
        transfer_id: id,
        sender_hospital_id: sender,
        recipient_hospital_id: rcpt,
        bundle_sha256: sha256_hex(bundle),
        timestamp,
        nonce,
        signature: Vec::new(),
    };
    env.signature = signer.sign(&env.signing_payload())?.bytes;
    Ok(env)
}

/// Checks partner registration, freshness, replay cache, SHA-256 digest, and Ed25519 signature.
pub fn verify_transfer_envelope(
    env: &SignedTransferEnvelope,
    bundle: &[u8],
    rcpt: Uuid,
    partner: Result<Option<&PartnerHospitalKey>, &str>,
    now: DateTime<Utc>,
    max_skew: Duration,
    nonces: &mut NonceReplayCache,
) -> TransferDecision {
    use TransferRejectReason as R;
    let key = match partner {
        Err(err) => return TransferDecision::Unknown(err.to_owned()),
        Ok(None) => return TransferDecision::Reject(R::UnknownPartner),
        Ok(Some(k)) => k,
    };
    let stale = max_skew < Duration::zero() || (now - env.timestamp).abs() > max_skew;
    let checks = [
        (key.hospital_id != env.sender_hospital_id, R::UnknownPartner),
        (!key.is_active_at(now), R::PartnerRevoked),
        (env.recipient_hospital_id != rcpt, R::RecipientMismatch),
        (env.nonce.trim().is_empty(), R::EmptyNonce),
        (stale, R::StaleTimestamp),
        (
            nonces.contains(key.hospital_id, &env.nonce),
            R::ReplayedNonce,
        ),
    ];
    if let Some((_, reason)) = checks.into_iter().find(|(failed, _)| *failed) {
        return TransferDecision::Reject(reason);
    }
    let computed = sha256_hex(bundle);
    let expected = env.bundle_sha256.to_ascii_lowercase();
    if !constant_time_eq(computed.as_bytes(), expected.as_bytes()) {
        return TransferDecision::Reject(TransferRejectReason::DigestMismatch);
    }
    let Some(pubkey) = decode_hex_32(&key.verifying_key_hex) else {
        return TransferDecision::Unknown("malformed partner verifying key".to_owned());
    };
    let sig = Signature {
        alg: SignatureAlg::Ed25519,
        bytes: env.signature.clone(),
    };
    if verify(&sig, &pubkey, &env.signing_payload()).is_err() {
        return TransferDecision::Reject(TransferRejectReason::InvalidSignature);
    }
    nonces.record(key.hospital_id, env.nonce.clone());
    TransferDecision::Accept(TransferProvenance {
        source_hospital_id: key.hospital_id,
        verified_at: now,
        bundle_sha256: computed,
    })
}

/// Maps a fail-closed transfer verdict into a receiving hospital inbox action.
pub fn to_inbox_action(decision: TransferDecision, claimed_sender_id: Uuid) -> TransferInboxAction {
    match decision {
        TransferDecision::Accept(prov) => TransferInboxAction::AcceptAndImport(prov),
        TransferDecision::Reject(r) => TransferInboxAction::RejectWithReason(r, claimed_sender_id),
        TransferDecision::Unknown(r) => TransferInboxAction::Quarantine(r, claimed_sender_id),
    }
}

#[cfg(test)]
#[path = "ehr_transfer_tests.rs"]
mod tests;
