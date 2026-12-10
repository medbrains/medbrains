//! Signed partner hospital EHR transfer protocol (`MB-116..MB-119`).

use std::collections::{HashMap, VecDeque};
use std::fmt::Write;

use chrono::{DateTime, Duration, Utc};
use medbrains_core::signature::{
    Ed25519Signer, Signature, SignatureAlg, SignatureError, Signer, verify,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

/// Default maximum allowed clock skew for signed transfer envelopes (±5 minutes).
pub const DEFAULT_MAX_SKEW_SECS: i64 = 300;
/// Default capacity for the in-memory nonce replay cache.
pub const DEFAULT_REPLAY_CACHE_CAP: usize = 4096;

/// Computes lowercase hex SHA-256 (FIPS 180-4) using the workspace `sha2` crate.
pub fn sha256_hex(data: &[u8]) -> String {
    let digest = Sha256::digest(data);
    let mut out = String::with_capacity(64);
    for byte in digest {
        let _ = write!(out, "{byte:02x}");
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

/// TTL-bounded tracker rejecting replayed `(sender_hospital_id, nonce)` pairs (`MB-118`).
///
/// Entries are pruned only once their retention window expires (`recorded_at < now - ttl`).
/// When at memory capacity with only fresh entries, `record` fails closed instead of evicting.
#[derive(Debug)]
pub struct NonceReplayCache {
    cap: usize,
    seen: HashMap<(Uuid, String), DateTime<Utc>>,
    order: VecDeque<((Uuid, String), DateTime<Utc>)>,
}

impl Default for NonceReplayCache {
    /// Creates a replay cache with `DEFAULT_REPLAY_CACHE_CAP` so replay checks stay active.
    fn default() -> Self {
        Self::new(DEFAULT_REPLAY_CACHE_CAP)
    }
}

impl NonceReplayCache {
    /// Creates a replay cache holding at most `cap` active nonces.
    pub fn new(cap: usize) -> Self {
        Self {
            cap,
            seen: HashMap::new(),
            order: VecDeque::new(),
        }
    }

    /// Prunes entries whose retention window (`ttl`) has elapsed at `now`.
    pub fn prune(&mut self, now: DateTime<Utc>, ttl: Duration) {
        let cutoff = now - ttl;
        while self.order.front().is_some_and(|(_, ts)| *ts < cutoff) {
            if let Some((key, ts)) = self.order.pop_front()
                && self.seen.get(&key) == Some(&ts)
            {
                self.seen.remove(&key);
            }
        }
    }

    /// Returns true when `(sender, nonce)` is still active inside its replay window.
    pub fn contains(
        &mut self,
        sender: Uuid,
        nonce: &str,
        now: DateTime<Utc>,
        ttl: Duration,
    ) -> bool {
        self.prune(now, ttl);
        self.seen.contains_key(&(sender, nonce.to_owned()))
    }

    /// Records a verified `(sender, nonce)` at `now`, failing closed when fresh entries fill `cap`.
    pub fn record(
        &mut self,
        sender: Uuid,
        nonce: String,
        now: DateTime<Utc>,
        ttl: Duration,
    ) -> Result<(), &'static str> {
        self.prune(now, ttl);
        let key = (sender, nonce);
        if self.seen.contains_key(&key) {
            return Err("replayed nonce");
        }
        if self.cap == 0 || self.seen.len() >= self.cap {
            return Err("replay cache full; refusing to evict fresh nonces");
        }
        self.seen.insert(key.clone(), now);
        self.order.push_back((key, now));
        Ok(())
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
    let ttl = max_skew + max_skew;
    let checks = [
        (key.hospital_id != env.sender_hospital_id, R::UnknownPartner),
        (!key.is_active_at(now), R::PartnerRevoked),
        (env.recipient_hospital_id != rcpt, R::RecipientMismatch),
        (env.nonce.trim().is_empty(), R::EmptyNonce),
        (stale, R::StaleTimestamp),
        (
            nonces.contains(key.hospital_id, &env.nonce, now, ttl),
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
    if let Err(err) = nonces.record(key.hospital_id, env.nonce.clone(), now, ttl) {
        return TransferDecision::Unknown(err.to_owned());
    }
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
