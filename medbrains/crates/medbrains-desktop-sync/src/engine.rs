//! FIFO outbox replay engine and `reqwest` HTTP/2 transport implementation.
use crate::traits::{OutboxStore, SyncTransport};
use crate::types::{BackoffPolicy, OutboxItem, SyncEndpoint, SyncError, SyncOutcome, SyncReport};
use async_trait::async_trait;
use reqwest::{Client, Method, RequestBuilder, header};
use std::{fmt, time::Duration};
const MAX_BATCH_CAP: usize = 256;
const REVOKED_HDR: &str = "X-MedBrains-Device-Revoked";
/// Local-first FIFO sync engine parameterized by a [`SyncTransport`].
#[derive(Debug)]
pub struct SyncEngine<T: SyncTransport> {
    transport: T,
    /// Exponential backoff policy exposed to callers scheduling retries.
    pub backoff: BackoffPolicy,
}
impl<T: SyncTransport> SyncEngine<T> {
    /// Creates a new sync engine with the given transport and backoff policy.
    pub const fn new(transport: T, backoff: BackoffPolicy) -> Self {
        Self { transport, backoff }
    }
    /// Runs one bounded FIFO sync cycle against `store`.
    pub async fn sync_once<S: OutboxStore>(
        &self,
        store: &mut S,
        max_batch: usize,
    ) -> Result<SyncReport, SyncError> {
        use SyncOutcome as O;
        let mut r = SyncReport::default();
        match self.transport.probe_health().await {
            Ok(true) => r.online = true,
            Ok(false) | Err(SyncError::Offline) => return Ok(r),
            Err(SyncError::DeviceRevoked) => {
                store.wipe_on_revocation()?;
                r.revoked = true;
                return Ok(r);
            }
            Err(e) => return Err(e),
        }
        for item in store.pending_batch(max_batch.min(MAX_BATCH_CAP))? {
            match self.transport.push_item(&item).await {
                Ok(O::Synced) => {
                    store.mark_synced(item.id)?;
                    r.pushed += 1;
                }
                Ok(O::RetryLater(msg)) => {
                    store.mark_retry(item.id, &msg)?;
                    r.failed_retryable += 1;
                    break;
                }
                Ok(O::NeedsReview { status, reason }) => {
                    store.mark_needs_review(item.id, &format!("HTTP {status}: {reason}"))?;
                    r.needs_review += 1;
                }
                Ok(O::DeviceRevoked) | Err(SyncError::DeviceRevoked) => {
                    store.wipe_on_revocation()?;
                    r.revoked = true;
                    break;
                }
                Err(SyncError::Offline) => {
                    store.mark_retry(item.id, "offline")?;
                    (r.failed_retryable, r.online) = (r.failed_retryable + 1, false);
                    break;
                }
                Err(e) => return Err(e),
            }
        }
        Ok(r)
    }
}
/// Production HTTP/2 + TLS transport backed by `reqwest::Client`.
#[derive(Clone)]
pub struct HttpSyncTransport {
    ep: SyncEndpoint,
    auth: Option<String>,
    client: Client,
}
impl fmt::Debug for HttpSyncTransport {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HttpSyncTransport")
            .field("ep", &self.ep)
            .finish_non_exhaustive()
    }
}
impl HttpSyncTransport {
    /// Builds a bounded HTTP/2 + TLS transport for `ep` and `bearer_token`.
    pub fn new(ep: SyncEndpoint, bearer_token: &str) -> Result<Self, SyncError> {
        let client = Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(15))
            .https_only(ep.0.scheme() == "https")
            .build()
            .map_err(|e| SyncError::InvalidEndpoint(e.to_string()))?;
        let auth = (!bearer_token.is_empty()).then(|| format!("Bearer {bearer_token}"));
        Ok(Self { ep, auth, client })
    }
    /// Builds a request for `path` with desktop client and optional bearer headers.
    fn req(&self, m: Method, path: &str) -> Result<RequestBuilder, SyncError> {
        let mut b = self
            .client
            .request(m, self.ep.resolve_path(path)?)
            .header("X-MedBrains-Client", self.ep.client_header());
        if let Some(v) = &self.auth {
            b = b.header(header::AUTHORIZATION, v);
        }
        Ok(b)
    }
    /// Maps an HTTP status and revocation signal to a [`SyncOutcome`] or [`SyncError`].
    pub(crate) fn classify(st: u16, rev: bool, body: &str) -> Result<SyncOutcome, SyncError> {
        if rev || st == 410 {
            return Ok(SyncOutcome::DeviceRevoked);
        }
        let reason: String = body.trim().chars().take(256).collect();
        match st {
            200..=299 => Ok(SyncOutcome::Synced),
            401 => Err(SyncError::AuthRequired),
            429 | 500..=599 => Ok(SyncOutcome::RetryLater(format!("HTTP {st}: {reason}"))),
            _ => Ok(SyncOutcome::NeedsReview { status: st, reason }),
        }
    }
}
#[async_trait]
impl SyncTransport for HttpSyncTransport {
    async fn probe_health(&self) -> Result<bool, SyncError> {
        let Ok(r) = self.req(Method::GET, "/api/health")?.send().await else {
            return Ok(false);
        };
        if r.headers().contains_key(REVOKED_HDR) || r.status().as_u16() == 410 {
            return Err(SyncError::DeviceRevoked);
        }
        Ok(r.status().is_success())
    }
    async fn push_item(&self, item: &OutboxItem) -> Result<SyncOutcome, SyncError> {
        let m = Method::from_bytes(item.method.as_bytes())
            .map_err(|e| SyncError::InvalidEndpoint(e.to_string()))?;
        let req = self
            .req(m, &item.path)?
            .header("Idempotency-Key", item.idempotency_key.to_string())
            .header(header::CONTENT_TYPE, "application/json")
            .body(item.payload_json.clone());
        let Ok(r) = req.send().await else {
            return Ok(SyncOutcome::RetryLater("network error".into()));
        };
        let (st, rev) = (r.status().as_u16(), r.headers().contains_key(REVOKED_HDR));
        Self::classify(st, rev, &r.text().await.unwrap_or_default())
    }
}
