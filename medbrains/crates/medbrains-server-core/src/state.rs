use std::sync::Arc;

use jsonwebtoken::{DecodingKey, EncodingKey};
use medbrains_authz::AuthzBackend;
use medbrains_db_topology::TopologyDispatcher;
use sqlx::PgPool;

use crate::middleware::system_state::SystemStateCache;
use crate::queue_broadcast::QueueBroadcaster;
use crate::s3_presign::S3Presign;

/// Cookie configuration for `HttpOnly` cookie-based auth.
#[derive(Debug, Clone)]
pub struct CookieConfig {
    pub domain: Option<String>,
    pub secure: bool,
    pub cors_origin: String,
}

/// Where the Gotenberg PDF renderer listens, with the pooled HTTP client to reach it.
///
/// Only the address lives here: the client itself is
/// `medbrains_print::gotenberg::GotenbergClient`, built from this by the few
/// crates that print, so the print engine stays out of every crate that sees
/// `AppState` (docs/decisions/2026-11-30-print-out-of-server-core.md).
#[derive(Debug, Clone)]
pub struct PdfRenderer {
    pub url: String,
    pub http: reqwest::Client,
}

impl PdfRenderer {
    /// A renderer at `url`, reached through the given pooled client.
    #[must_use]
    pub fn new(url: &str, http: reqwest::Client) -> Self {
        Self {
            url: url.to_owned(),
            http,
        }
    }
}

/// Shared application state — available to all route handlers via Axum's `State` extractor.
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub jwt_encoding_key: EncodingKey,
    pub jwt_decoding_key: DecodingKey,
    pub cookie_config: CookieConfig,
    /// Broadcaster for real-time TV display updates
    pub queue_broadcaster: QueueBroadcaster,
    /// Real-time notification fan-out hub (RFC-NOTIFICATION-SYSTEM). Every
    /// notification is published here for live WS delivery to web/mobile/TV/kiosk.
    pub notifications: crate::notification_hub::NotificationHub,
    /// Trusted proxy CIDRs for X-Forwarded-For validation.
    /// Only trust forwarded headers if the direct connection is from one of these networks.
    pub trusted_proxies: Arc<Vec<ipnet::IpNet>>,
    /// Sprint A.6: per-tenant system_state cache (normal/degraded/read_only).
    pub system_state_cache: Arc<SystemStateCache>,
    /// Sprint B.4.4: per-tenant DB topology router (Aurora vs Patroni).
    /// Routes that need a tenant-specific pool call
    /// `state.topology.writer_pool(tenant_id).await?` instead of
    /// consuming `state.db` directly. Existing call sites are unchanged
    /// — Aurora-default tenants still use `state.db`.
    pub topology: Arc<dyn TopologyDispatcher>,
    /// ReBAC backend (SpiceDB or Postgres-native fallback). Per-resource
    /// access checks: `state.authz.check(&ctx, Relation::Viewer, "patient", id)`.
    /// See `crates/medbrains-authz` and `infra/spicedb/schema.zed`.
    pub authz: Arc<dyn AuthzBackend>,
    /// Per-tenant secrets resolver — used by webhook handlers
    /// (NHCX callback, ABDM consent CM webhooks) that arrive without
    /// a JWT and need to look up tenant crypto material.
    pub secret_resolver: Arc<dyn medbrains_core::secrets::SecretResolver>,
    /// S3-compatible presigned URL generator. None when S3_BUCKET is not configured
    /// (dev/on-prem deployments that use local file storage).
    pub s3: Option<Arc<dyn S3Presign>>,
    /// Headless-Chrome PDF renderer (None = documents API disabled).
    pub gotenberg: Option<PdfRenderer>,
    /// Object storage for generated documents (LocalFs by default —
    /// zero-cost and on-prem native; S3-compatible adapter is a
    /// follow-up). Downloads stream through the authenticated API.
    pub documents_store: Arc<dyn medbrains_core::object_store::ObjectStore>,
    /// Limits and per-tenant slots for report, analytics and dashboard reads
    /// (`crate::report_runner`). Their pool is `topology.reader_pool`.
    pub reports: crate::report_runner::ReportGate,
}

impl std::fmt::Debug for AppState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AppState")
            .field("db", &"PgPool")
            .field("jwt_encoding_key", &"[redacted]")
            .field("jwt_decoding_key", &"[redacted]")
            .field("cookie_config", &self.cookie_config)
            .field("queue_broadcaster", &self.queue_broadcaster)
            .field("trusted_proxies", &self.trusted_proxies.len())
            .field("system_state_cache", &"Arc<SystemStateCache>")
            .field("topology", &"Arc<dyn TopologyDispatcher>")
            .field("authz", &"Arc<dyn AuthzBackend>")
            .field("s3", &self.s3.is_some())
            .field("reports", &self.reports.limits())
            .finish()
    }
}
