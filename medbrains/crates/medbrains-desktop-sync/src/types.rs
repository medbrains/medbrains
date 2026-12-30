//! Core types for the desktop offline sync engine.
use serde::{Deserialize, Serialize};
use thiserror::Error;
use url::Url;
use uuid::Uuid;

/// Failure modes surfaced by the sync engine, transport, or outbox store.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum SyncError {
    #[error("workstation is offline")]
    Offline,
    #[error("authentication required")]
    AuthRequired,
    #[error("authorization denied")]
    Forbidden,
    #[error("sync conflict: {0}")]
    Conflict(String),
    #[error("device has been revoked")]
    DeviceRevoked,
    #[error("server error {0}: {1}")]
    Server(u16, String),
    #[error("outbox store error: {0}")]
    Store(String),
    #[error("invalid sync endpoint: {0}")]
    InvalidEndpoint(String),
}
/// Validated remote sync origin with pinned desktop client identity header.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncEndpoint(pub(crate) Url);
impl SyncEndpoint {
    /// Parses a production `https://` sync origin.
    pub fn parse(raw: &str) -> Result<Self, SyncError> {
        Self::parse_with_localhost(raw, false)
    }
    /// Parses a sync origin, optionally permitting `http://localhost` for tests.
    pub fn parse_with_localhost(raw: &str, allow_local: bool) -> Result<Self, SyncError> {
        let u = Url::parse(raw.trim()).map_err(|e| SyncError::InvalidEndpoint(e.to_string()))?;
        let local = matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        let scheme_ok = u.scheme() == "https" || (allow_local && u.scheme() == "http" && local);
        let bare = u.origin().is_tuple()
            && u.as_str().trim_end_matches('/') == u.origin().ascii_serialization();
        if !scheme_ok || !bare {
            return Err(SyncError::InvalidEndpoint("invalid https origin".into()));
        }
        Ok(Self(u))
    }
    /// Returns the validated origin string without a trailing slash.
    pub fn base_url(&self) -> &str {
        self.0.as_str().trim_end_matches('/')
    }
    /// Returns the fixed `X-MedBrains-Client` header value (`"medbrains-desktop"`).
    pub const fn client_header(&self) -> &'static str {
        "medbrains-desktop"
    }
    /// Safely joins a relative API path onto this validated origin.
    pub fn resolve_path(&self, path: &str) -> Result<Url, SyncError> {
        let ok = path.starts_with('/') && !path.starts_with("//") && !path.contains("..");
        ok.then(|| self.0.join(path).ok())
            .flatten()
            .filter(|u| u.origin() == self.0.origin())
            .ok_or_else(|| SyncError::InvalidEndpoint(format!("invalid path: {path}")))
    }
}
/// Single queued local-first write waiting for idempotent cloud replay.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutboxItem {
    pub id: i64,
    pub idempotency_key: Uuid,
    pub method: String,
    pub path: String,
    pub payload_json: String,
    pub attempts: u32,
}
/// Per-item delivery result returned by a [`crate::SyncTransport`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyncOutcome {
    Synced,
    RetryLater(String),
    NeedsReview { status: u16, reason: String },
    DeviceRevoked,
}
/// Summary metrics for one [`crate::SyncEngine::sync_once`] cycle.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SyncReport {
    pub pushed: usize,
    pub failed_retryable: usize,
    pub needs_review: usize,
    pub revoked: bool,
    pub online: bool,
}
/// Deterministic bounded exponential backoff policy for retry scheduling.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackoffPolicy {
    pub base_ms: u64,
    pub max_ms: u64,
}
impl Default for BackoffPolicy {
    fn default() -> Self {
        Self {
            base_ms: 1_000,
            max_ms: 60_000,
        }
    }
}
impl BackoffPolicy {
    /// Computes the deterministic retry delay in milliseconds for `attempt`.
    pub fn delay_ms(&self, attempt: u32) -> u64 {
        self.base_ms
            .saturating_mul(1_u64 << attempt.min(62))
            .min(self.max_ms)
    }
}
