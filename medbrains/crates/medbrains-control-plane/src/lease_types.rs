//! Wire types, errors, and entitlement states for post-quantum hybrid `.mblease` v2 (CP-1c).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::intake::{DeploymentSubstrate, PackageEdition};

/// Current `.mblease` wire format version.
pub const LEASE_FORMAT_VERSION: u8 = 2;
/// Mandatory hybrid dual-signature AND-policy wire identifier.
pub const HYBRID_SIG_ALG: &str = "ed25519+ml-dsa-65";

/// Errors raised while signing, verifying, or checking entitlements on a `.mblease`.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum LeaseError {
    #[error("unsupported lease format version: {0}")]
    UnsupportedFormat(u8),
    #[error("unsupported signature algorithm: {0}")]
    UnsupportedAlgorithm(String),
    #[error("invalid lease payload: {0}")]
    InvalidPayload(&'static str),
    #[error("signing failed: {0}")]
    SigningFailed(String),
    #[error("signature encoding invalid")]
    InvalidEncoding,
    #[error("ed25519 signature verification failed")]
    Ed25519Mismatch,
    #[error("ml-dsa-65 post-quantum signature verification failed")]
    MlDsa65Mismatch,
    #[error("lease rollback detected: seq {got} < watermark {min}")]
    SequenceRollback { got: u64, min: u64 },
    #[error("revocation epoch rollback: {got} < {min}")]
    RevocationRollback { got: u64, min: u64 },
    #[error("brick `{0}` is in statutory read-only archive; mutations are refused")]
    BrickArchived(String),
    #[error("brick `{0}` is not enabled in this lease")]
    BrickDisabled(String),
}

/// Lifecycle state of one brick inside a signed `.mblease`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum BrickState { Enabled, Provisioning, ReadOnlyArchive, Disabled }

impl BrickState {
    /// True when the brick incurs an active subscription charge.
    #[must_use]
    pub const fn is_billable(self) -> bool {
        matches!(self, Self::Enabled | Self::Provisioning)
    }
}

/// Per-brick entitlement entry embedded in a `.mblease`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BrickEntitlement {
    pub state: BrickState,
    pub seat_limit: Option<u32>,
    pub bed_limit: Option<u32>,
}

/// Canonical unsigned `.mblease` v2 payload signed by Control Plane keys.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LeasePayload {
    pub format: u8,
    pub lease_id: String,
    pub lease_seq: u64,
    pub org_id: String,
    pub hospital_id: String,
    pub deployment_id: String,
    pub machine_fingerprint_sha384: String,
    pub substrate: DeploymentSubstrate,
    pub edition: PackageEdition,
    pub issued_at_unix: u64,
    pub valid_until_unix: u64,
    pub grace_days: u16,
    pub revocation_epoch: u64,
    pub bricks: BTreeMap<String, BrickEntitlement>,
    pub max_beds: u32,
    pub max_seats: u32,
    pub soft_grace_pct: u8,
    pub entitles: Vec<String>,
}

/// Dual-signature block enforcing both classical Ed25519 and post-quantum ML-DSA-65.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HybridLeaseSignatures {
    pub sig_alg: String,
    pub key_ver: u32,
    pub ed25519_b64: String,
    pub ml_dsa_65_b64: String,
}

/// Signed `.mblease` v2 envelope distributed to hospital data planes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignedLease {
    pub payload: LeasePayload,
    pub signatures: HybridLeaseSignatures,
}

/// Public verification key pair required to verify a hybrid `.mblease`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeaseVerifyKey {
    pub key_ver: u32,
    pub ed25519_pub: Vec<u8>,
    pub ml_dsa_65_pub: Vec<u8>,
}

/// Locally persisted anti-rollback and clock-skew watermark.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct LeaseWatermark {
    pub min_lease_seq: u64,
    pub min_revocation_epoch: u64,
    pub max_observed_unix: u64,
}

/// Effective validity state of a cryptographically verified `.mblease`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum LeaseStatus {
    Active,
    Grace { expires_at_unix: u64 },
    Expired,
}
