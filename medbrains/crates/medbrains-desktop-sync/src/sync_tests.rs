#![cfg(test)]
//! Unit and loopback integration tests for `medbrains-desktop-sync`.
use std::{collections::VecDeque, error::Error, sync::Mutex};

use async_trait::async_trait;
use tokio::{io::AsyncReadExt, io::AsyncWriteExt, net::TcpListener};
use uuid::Uuid;

use crate::{
    BackoffPolicy, HttpSyncTransport, OutboxItem, OutboxStore, SyncEndpoint, SyncEngine,
    SyncError as E, SyncOutcome as O, SyncReport, SyncTransport,
};

/// In-memory FIFO outbox store recording all state transitions.
#[derive(Debug, Default)]
struct MockStore {
    pending: Vec<OutboxItem>,
    synced: Vec<i64>,
    review: Vec<(i64, String)>,
    wiped: bool,
    calls: usize,
}

impl MockStore {
    /// Creates a store pre-populated with `n` sequential FIFO outbox items.
    fn with(n: i64) -> Self {
        let pending = (1..=n).map(mk_item).collect();
        Self {
            pending,
            ..Self::default()
        }
    }
}

/// Builds a synthetic outbox item with sequential `id`.
fn mk_item(id: i64) -> OutboxItem {
    OutboxItem {
        id,
        idempotency_key: Uuid::new_v4(),
        method: "POST".into(),
        path: format!("/api/opd/tokens/{id}"),
        payload_json: format!(r#"{{"token":{id}}}"#),
        attempts: 0,
    }
}

impl OutboxStore for MockStore {
    fn pending_batch(&mut self, limit: usize) -> Result<Vec<OutboxItem>, E> {
        self.calls += 1;
        Ok(self.pending.iter().take(limit).cloned().collect())
    }
    fn mark_synced(&mut self, id: i64) -> Result<(), E> {
        self.synced.push(id);
        self.pending.retain(|i| i.id != id);
        Ok(())
    }
    fn mark_retry(&mut self, id: i64, _err: &str) -> Result<(), E> {
        if let Some(i) = self.pending.iter_mut().find(|i| i.id == id) {
            i.attempts += 1;
        }
        Ok(())
    }
    fn mark_needs_review(&mut self, id: i64, err: &str) -> Result<(), E> {
        self.review.push((id, err.into()));
        self.pending.retain(|i| i.id != id);
        Ok(())
    }
    fn wipe_on_revocation(&mut self) -> Result<(), E> {
        self.wiped = true;
        self.pending.clear();
        Ok(())
    }
}

/// Scripted mock transport returning preset probe and push results.
#[derive(Debug)]
struct MockTx {
    probe: Result<bool, E>,
    res: Mutex<VecDeque<Result<O, E>>>,
}

/// Builds a [`SyncEngine`] backed by a scripted [`MockTx`].
fn mk_eng(probe: Result<bool, E>, res: Vec<Result<O, E>>) -> SyncEngine<MockTx> {
    let tx = MockTx {
        probe,
        res: Mutex::new(VecDeque::from(res)),
    };
    SyncEngine::new(tx, BackoffPolicy::default())
}

#[async_trait]
impl SyncTransport for MockTx {
    async fn probe_health(&self) -> Result<bool, E> {
        match &self.probe {
            Ok(v) => Ok(*v),
            Err(E::Offline) => Err(E::Offline),
            Err(E::DeviceRevoked) => Err(E::DeviceRevoked),
            Err(e) => Err(E::Store(e.to_string())),
        }
    }
    async fn push_item(&self, _item: &OutboxItem) -> Result<O, E> {
        let next = self.res.lock().ok().and_then(|mut q| q.pop_front());
        next.unwrap_or(Ok(O::Synced))
    }
}

/// Offline health probe short-circuits without querying outbox or consuming attempts.
#[tokio::test]
async fn offline_short_circuit_preserves_attempts() -> Result<(), E> {
    for probe in [Ok(false), Err(E::Offline)] {
        let mut s = MockStore::with(2);
        assert_eq!(
            mk_eng(probe, vec![]).sync_once(&mut s, 10).await?,
            SyncReport::default()
        );
        assert!(s.calls == 0 && s.pending.iter().all(|i| i.attempts == 0));
    }
    Ok(())
}

/// FIFO replay pushes in order and halts immediately on the first retryable error.
#[tokio::test]
async fn fifo_push_stops_on_retryable_error() -> Result<(), E> {
    let mut s = MockStore::with(3);
    let eng = mk_eng(
        Ok(true),
        vec![
            Ok(O::Synced),
            Ok(O::RetryLater("503".into())),
            Ok(O::Synced),
        ],
    );
    let r = eng.sync_once(&mut s, 10).await?;
    assert_eq!((r.pushed, r.failed_retryable, r.online), (1, 1, true));
    assert_eq!(
        (s.synced, s.pending.len(), s.pending[0].id),
        (vec![1], 2, 2)
    );
    assert_eq!((s.pending[0].attempts, s.pending[1].attempts), (1, 0));
    Ok(())
}

/// 403 and 409 rejections are flagged for staff review without silent drop; later items continue.
#[tokio::test]
async fn needs_review_403_and_409_never_silently_dropped() -> Result<(), E> {
    let r403 = Ok(O::NeedsReview {
        status: 403,
        reason: "denied".into(),
    });
    let r409 = Ok(O::NeedsReview {
        status: 409,
        reason: "conflict".into(),
    });
    let mut s = MockStore::with(3);
    let r = mk_eng(Ok(true), vec![r403, r409, Ok(O::Synced)])
        .sync_once(&mut s, 10)
        .await?;
    assert_eq!((r.pushed, r.needs_review, s.synced), (1, 2, vec![3]));
    assert_eq!(s.review[0], (1, "HTTP 403: denied".into()));
    assert_eq!(s.review[1], (2, "HTTP 409: conflict".into()));
    Ok(())
}

/// Device revocation during push or probe triggers immediate local wipe and aborts.
#[tokio::test]
async fn device_revoked_triggers_immediate_wipe() -> Result<(), E> {
    let mut s = MockStore::with(3);
    let eng = mk_eng(
        Ok(true),
        vec![Ok(O::Synced), Ok(O::DeviceRevoked), Ok(O::Synced)],
    );
    let r = eng.sync_once(&mut s, 10).await?;
    assert!(r.revoked && s.wiped && s.pending.is_empty() && r.pushed == 1);

    let mut s2 = MockStore::with(2);
    let r2 = mk_eng(Err(E::DeviceRevoked), vec![])
        .sync_once(&mut s2, 10)
        .await?;
    assert!(r2.revoked && s2.wiped && s2.pending.is_empty());
    Ok(())
}

/// 401 authentication failure aborts the cycle without dropping items.
#[tokio::test]
async fn auth_required_aborts_without_marking_synced() {
    let mut s = MockStore::with(1);
    let res = mk_eng(Ok(true), vec![Err(E::AuthRequired)])
        .sync_once(&mut s, 10)
        .await;
    assert_eq!(res, Err(E::AuthRequired));
    assert!(s.synced.is_empty() && s.pending.len() == 1);
}

/// Bounded exponential backoff doubles deterministically and caps without overflow.
#[test]
fn backoff_policy_exponential_and_capped() {
    let p = BackoffPolicy {
        base_ms: 500,
        max_ms: 5_000,
    };
    assert_eq!(
        (p.delay_ms(0), p.delay_ms(1), p.delay_ms(2)),
        (500, 1_000, 2_000)
    );
    assert_eq!(
        (p.delay_ms(3), p.delay_ms(4), p.delay_ms(u32::MAX)),
        (4_000, 5_000, 5_000)
    );
    let zero = BackoffPolicy {
        base_ms: 0,
        max_ms: 5_000,
    };
    assert_eq!(zero.delay_ms(2), 0);
}

/// Endpoint validation enforces HTTPS, allows localhost in tests, and blocks traversal.
#[test]
fn endpoint_validates_https_and_paths() -> Result<(), E> {
    let prod = SyncEndpoint::parse("https://hms.example.org/")?;
    assert_eq!(prod.base_url(), "https://hms.example.org");
    assert_eq!(prod.client_header(), "medbrains-desktop");
    assert_eq!(
        prod.resolve_path("/api/p")?.as_str(),
        "https://hms.example.org/api/p"
    );
    for bad in [
        "http://h.org",
        "http://localhost:8080",
        "https://u:p@h.org",
        "https://h.org?x=1",
    ] {
        assert!(SyncEndpoint::parse(bad).is_err());
    }
    for bad_path in ["api/no-slash", "//evil.example.org/x", "/api/../admin"] {
        assert!(prod.resolve_path(bad_path).is_err());
    }
    let local = SyncEndpoint::parse_with_localhost("http://localhost:8080", true)?;
    assert_eq!(local.base_url(), "http://localhost:8080");
    assert!(SyncEndpoint::parse_with_localhost("http://192.168.1.5:8080", true).is_err());
    Ok(())
}

/// HTTP status classifier maps all response classes without collapsing authz or revocation.
#[test]
fn classify_status_maps_http_codes() -> Result<(), E> {
    let cls = HttpSyncTransport::classify;
    assert_eq!(cls(200, false, "ok")?, O::Synced);
    assert_eq!(cls(401, false, ""), Err(E::AuthRequired));
    assert_eq!(
        cls(403, false, "no")?,
        O::NeedsReview {
            status: 403,
            reason: "no".into()
        }
    );
    assert_eq!(
        cls(409, false, "dup")?,
        O::NeedsReview {
            status: 409,
            reason: "dup".into()
        }
    );
    assert_eq!(
        cls(422, false, "bad")?,
        O::NeedsReview {
            status: 422,
            reason: "bad".into()
        }
    );
    assert_eq!(cls(410, false, "")?, O::DeviceRevoked);
    assert_eq!(cls(200, true, "")?, O::DeviceRevoked);
    assert!(matches!(cls(429, false, "")?, O::RetryLater(_)));
    assert!(matches!(cls(503, false, "")?, O::RetryLater(_)));
    Ok(())
}

/// Reads one HTTP request from a loopback TCP connection and writes a fixed response.
async fn serve_one(ln: &TcpListener, status: &str) -> Result<String, Box<dyn Error>> {
    let (mut s, _) = ln.accept().await?;
    let mut buf = vec![0_u8; 4096];
    let n = s.read(&mut buf).await?;
    let r = format!("HTTP/1.1 {status}\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
    s.write_all(r.as_bytes()).await?;
    Ok(String::from_utf8_lossy(&buf[..n]).to_string())
}

/// Live loopback HTTP transport sends desktop client, idempotency, and bearer headers.
#[tokio::test]
async fn http_transport_sends_required_headers_over_loopback() -> Result<(), Box<dyn Error>> {
    let ln = TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}", ln.local_addr()?);
    let tx = HttpSyncTransport::new(SyncEndpoint::parse_with_localhost(&url, true)?, "tok")?;
    let item = mk_item(7);
    let key = item.idempotency_key;
    let srv = tokio::spawn(async move {
        let h = serve_one(&ln, "200 OK").await.unwrap_or_default();
        let p = serve_one(&ln, "201 Created").await.unwrap_or_default();
        (h, p)
    });
    assert!(tx.probe_health().await?);
    assert_eq!(tx.push_item(&item).await?, O::Synced);
    let (h, p) = srv.await?;
    let (h_lo, p_lo) = (h.to_ascii_lowercase(), p.to_ascii_lowercase());
    assert!(h_lo.contains("x-medbrains-client: medbrains-desktop"));
    assert!(p_lo.contains("x-medbrains-client: medbrains-desktop"));
    assert!(p_lo.contains(&format!("idempotency-key: {key}")));
    assert!(p_lo.contains("authorization: bearer tok"));
    assert!(!format!("{tx:?}").contains("tok"));
    Ok(())
}

/// Mid-batch offline error records a retry and flips `online` to false.
#[tokio::test]
async fn mid_batch_offline_marks_retry_and_stops() -> Result<(), E> {
    let mut s = MockStore::with(2);
    let r = mk_eng(Ok(true), vec![Err(E::Offline), Ok(O::Synced)])
        .sync_once(&mut s, 10)
        .await?;
    assert_eq!(
        (r.online, r.failed_retryable, s.pending[0].attempts),
        (false, 1, 1)
    );
    assert_eq!(s.pending[1].attempts, 0);
    Ok(())
}
