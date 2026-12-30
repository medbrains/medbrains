//! Public data types and error definitions for the encrypted desktop offline vault.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;
use uuid::Uuid;

/// Errors returned by encrypted desktop vault operations.
#[derive(Debug, Error)]
pub enum VaultError {
    /// Wrong staff PIN or mismatched OS-keystore device secret.
    #[error("invalid vault credentials")]
    InvalidCredentials,
    /// Hospital admin revoked this paired device; local data must be wiped.
    #[error("device pairing has been revoked")]
    DeviceRevoked,
    /// Pre-allocated offline UHID or OPD token range is exhausted; reconnect to refill.
    #[error("offline id block '{0}' is exhausted")]
    IdBlockExhausted(String),
    /// Requested offline ID block kind has not been provisioned yet.
    #[error("offline id block '{0}' is not installed")]
    IdBlockMissing(String),
    /// AEAD encryption/decryption or key derivation failed.
    #[error("vault cryptographic failure")]
    Crypto,
    /// JSON serialization or deserialization failed.
    #[error("vault payload serialization error")]
    Codec,
    /// Underlying SQLite error.
    #[error("vault database error: {0}")]
    Db(#[from] rusqlite::Error),
    /// Filesystem I/O error.
    #[error("vault filesystem error: {0}")]
    Io(#[from] std::io::Error),
    /// OS keystore operation failed (never includes secret material).
    #[error("vault keystore error: {0}")]
    KeyStore(String),
    /// Current OS lacks a supported native keystore backend (fail closed).
    #[error("os keystore unsupported on this platform")]
    UnsupportedOs,
}

/// Metadata issued by the hospital server when pairing a clinic PC ("Add a Device").
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DevicePairing {
    /// Server-assigned paired device UUID.
    pub device_id: Uuid,
    /// Hospital tenant UUID.
    pub tenant_id: Uuid,
    /// Verified HTTPS origin of the hospital server.
    pub server_origin: String,
}

/// Server-allocated sequential ID range assigned exclusively to one paired PC while offline.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OfflineIdBlock {
    /// Owning hospital tenant UUID.
    pub tenant_id: Uuid,
    /// Series identifier (e.g. `"uhid"` or `"opd_token"`).
    pub kind: String,
    /// Prefix prepended to formatted numbers (e.g. `"RH-"` or `"OP-"`).
    pub prefix: String,
    /// First unused sequence integer in this block.
    pub next_seq: i64,
    /// Inclusive upper sequence bound for this block.
    pub max_seq: i64,
    /// Zero-padding width (e.g. `6` for `RH-900001`, `3` for `OP-901`).
    pub pad_width: u8,
}

/// Decrypted outbox mutation ready to replay over HTTPS with its idempotency key.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct QueuedMutation {
    /// Stable UUID sent as `Idempotency-Key` so retries never duplicate clinical records.
    pub mutation_id: Uuid,
    /// Relative API path on the hospital server (e.g. `/api/patients`).
    pub endpoint: String,
    /// HTTP method (`POST`, `PUT`, `PATCH`).
    pub method: String,
    /// Decrypted JSON request body.
    pub payload: Value,
    /// Number of prior failed sync attempts.
    pub attempts: i64,
    /// ISO-8601 UTC timestamp when the action was queued offline.
    pub created_at: String,
}

/// Summary counts shown in the desktop status indicator without exposing PHI.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultStatus {
    /// Paired device identifier.
    pub device_id: Uuid,
    /// Hospital server HTTPS origin.
    pub server_origin: String,
    /// Count of encrypted patients cached locally.
    pub cached_patients: i64,
    /// Count of pending mutations waiting for internet sync.
    pub pending_mutations: i64,
    /// Count of local tamper-evident offline audit records.
    pub audit_entries: i64,
}

/// Encrypted-at-rest patient record cached in the local desktop vault (zero plaintext PHI on disk).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PatientRecord {
    pub record_id: Uuid,
    pub tenant_id: Uuid,
    pub uhid: String,
    pub phone: String,
    pub full_name: String,
    pub payload: Value,
    pub updated_at: String,
}

/// Offline clinical mutation persisted in the encrypted sync outbox (`Idempotency-Key` = `id`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OutboxEntry {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub endpoint: String,
    pub method: String,
    pub payload: Value,
    pub status: String,
    pub attempts: i64,
    pub last_error: Option<String>,
    pub created_at: String,
}
