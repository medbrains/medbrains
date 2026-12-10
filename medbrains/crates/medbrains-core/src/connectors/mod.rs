//! External connector framework (MB-128): versioned metadata, capabilities,
//! sandbox/live mode, signed outbox envelopes, and tri-state delivery outcomes.

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::assurance::level_enum;

level_enum! { "Runtime mode selecting sandbox or live partner endpoints.", ConnectorMode { Sandbox, Live } }
level_enum! { "Capabilities an external connector may advertise.", ConnectorCapability { Webhook, Polling, BatchExport, ClaimsExchange, LabResults, Payment, RegulatoryFeed } }

/// Versioned static metadata describing a connector implementation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ConnectorMetadata {
    pub id: &'static str,
    pub version: &'static str,
    pub capabilities: &'static [ConnectorCapability],
}
/// Detached cryptographic signature metadata attached to an outbound payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PayloadSignature {
    pub algorithm: String,
    pub key_id: String,
    pub digest_hex: String,
    pub signed_at: DateTime<Utc>,
}
/// Idempotent, signed outbox envelope handed to a [`Connector`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutboxEnvelope {
    pub idempotency_key: String,
    pub tenant_id: Uuid,
    pub mode: ConnectorMode,
    pub capability: ConnectorCapability,
    pub payload: serde_json::Value,
    pub signature: PayloadSignature,
    pub created_at: DateTime<Utc>,
}
/// Tri-state delivery result: delivered, transient retryable, or permanent failure.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConnectorOutcome {
    Delivered(String),
    Retryable(String, u64),
    PermanentFailure(String, String),
}
/// Contract implemented by every outbound hospital integration connector.
#[async_trait]
pub trait Connector: Send + Sync {
    /// Static versioned metadata and supported capabilities.
    fn metadata(&self) -> ConnectorMetadata;
    /// Returns `true` when this connector advertises `capability`.
    fn supports(&self, capability: ConnectorCapability) -> bool {
        self.metadata().capabilities.contains(&capability)
    }
    /// Validates envelope invariants before network I/O is attempted.
    fn validate_envelope(&self, env: &OutboxEnvelope) -> Result<(), ConnectorOutcome> {
        let bad = if env.idempotency_key.trim().is_empty() {
            Some("missing_idempotency_key")
        } else if env.signature.digest_hex.trim().is_empty() {
            Some("missing_signature")
        } else if !self.supports(env.capability) {
            Some("unsupported_capability")
        } else {
            None
        };
        bad.map_or(Ok(()), |c| {
            Err(ConnectorOutcome::PermanentFailure(c.into(), c.into()))
        })
    }
    /// Dispatches a validated, idempotent outbox envelope to the external system.
    async fn dispatch(&self, envelope: &OutboxEnvelope) -> ConnectorOutcome;
}
