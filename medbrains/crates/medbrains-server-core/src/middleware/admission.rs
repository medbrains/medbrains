//! Per-tenant concurrency admission control & fast 503 load shedding (Shopify Little's Law).

#[cfg(test)]
#[path = "admission_tests.rs"]
mod tests;

use std::collections::HashMap;
use std::pin::Pin;
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderValue, StatusCode, header::RETRY_AFTER};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use http_body::{Body as HttpBody, Frame, SizeHint};
use serde_json::json;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use uuid::Uuid;

use crate::middleware::auth::Claims;

const MAX_TRACKED_TENANTS: usize = 4_096;

/// Limits for global and per-tenant concurrency admission control.
#[derive(Debug, Clone, Copy)]
pub struct AdmissionConfig {
    pub global_concurrency: usize,
    pub per_tenant_concurrency: usize,
    pub shed_pressure_threshold: f64,
    pub retry_after_secs: u64,
}

impl Default for AdmissionConfig {
    /// Returns production defaults (256 global, 32/tenant, 0.90 pressure, 2s retry).
    fn default() -> Self {
        Self {
            global_concurrency: 256,
            per_tenant_concurrency: 32,
            shed_pressure_threshold: 0.90,
            retry_after_secs: 2,
        }
    }
}

impl AdmissionConfig {
    /// Loads admission limits from `ADMISSION_*` environment variables with safe defaults.
    #[must_use]
    pub fn from_env() -> Self {
        let d = Self::default();
        let (pu, p64, thr) = (
            |v: &usize| *v > 0,
            |v: &u64| *v > 0,
            |v: &f64| (0.1..=1.0).contains(v),
        );
        Self {
            global_concurrency: env_or("ADMISSION_MAX_CONCURRENT_GLOBAL", d.global_concurrency, pu),
            per_tenant_concurrency: env_or(
                "ADMISSION_MAX_CONCURRENT_PER_TENANT",
                d.per_tenant_concurrency,
                pu,
            ),
            shed_pressure_threshold: env_or(
                "ADMISSION_PRESSURE_SHED_THRESHOLD",
                d.shed_pressure_threshold,
                thr,
            ),
            retry_after_secs: env_or("ADMISSION_RETRY_AFTER_SECS", d.retry_after_secs, p64),
        }
    }
}

/// Shared concurrency admission controller tracking Little's Law system pressure.
#[derive(Clone, Debug)]
pub struct AdmissionController {
    cfg: AdmissionConfig,
    global: Arc<Semaphore>,
    tenants: Arc<Mutex<HashMap<Uuid, Arc<Semaphore>>>>,
    busy: Arc<AtomicUsize>,
    window: Arc<Mutex<(u64, u64, u64)>>,
    shed: Arc<AtomicU64>,
    cpu_pressure_bps: Arc<AtomicU64>,
}

/// RAII permit decrementing `busy` automatically on drop (including panics/cancellations).
#[derive(Debug)]
pub struct AdmissionPermit {
    _global: Option<OwnedSemaphorePermit>,
    _tenant: Option<OwnedSemaphorePermit>,
    busy: Arc<AtomicUsize>,
}

impl Drop for AdmissionPermit {
    /// Releases the in-flight `busy` counter when the response stream finishes or cancels.
    fn drop(&mut self) {
        self.busy.fetch_sub(1, Ordering::AcqRel);
    }
}

/// Response body wrapper retaining an [`AdmissionPermit`] until streaming finishes or drops.
struct PermitBody {
    inner: Body,
    _permit: AdmissionPermit,
}

impl HttpBody for PermitBody {
    type Data = Bytes;
    type Error = axum::Error;
    /// Polls the underlying response frame while holding the admission permit.
    fn poll_frame(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Self::Data>, Self::Error>>> {
        Pin::new(&mut self.inner).poll_frame(cx)
    }
    /// Delegates end-of-stream status to the wrapped body.
    fn is_end_stream(&self) -> bool {
        self.inner.is_end_stream()
    }
    /// Delegates size hint to the wrapped body.
    fn size_hint(&self) -> SizeHint {
        self.inner.size_hint()
    }
}

impl AdmissionController {
    /// Creates an [`AdmissionController`] from explicit [`AdmissionConfig`].
    #[must_use]
    pub fn new(cfg: AdmissionConfig) -> Self {
        Self {
            global: Arc::new(Semaphore::new(cfg.global_concurrency.max(1))),
            tenants: Arc::new(Mutex::new(HashMap::new())),
            busy: Arc::new(AtomicUsize::new(0)),
            window: Arc::new(Mutex::new((window_bucket(), 0, 0))),
            shed: Arc::new(AtomicU64::new(0)),
            cpu_pressure_bps: Arc::new(AtomicU64::new(0)),
            cfg,
        }
    }
    /// Creates an [`AdmissionController`] configured from process environment variables.
    #[must_use]
    pub fn from_env() -> Self {
        Self::new(AdmissionConfig::from_env())
    }
    /// Updates observed CPU utilization pressure in `[0.0, 1.0]`.
    pub fn set_cpu_pressure(&self, ratio: f64) {
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let bps = (ratio.clamp(0.0, 1.0) * 10_000.0).round() as u64;
        self.cpu_pressure_bps.store(bps, Ordering::Relaxed);
    }
    /// Computes Little's Law pressure: `max(cpu, (busy / C) * (arrivals / max(1, admissions)))`.
    #[must_use]
    pub fn pressure(&self) -> f64 {
        let (arr, adm) = self.update_window(0, 0);
        let cpu = self.cpu_pressure_bps.load(Ordering::Relaxed) as f64 / 10_000.0;
        let busy = self.busy.load(Ordering::Acquire) as f64;
        let cap = self.cfg.global_concurrency.max(1) as f64;
        cpu.max((busy / cap) * (arr.max(1) as f64 / adm.max(1) as f64))
    }
    /// Returns total requests shed since process startup.
    #[must_use]
    pub fn shed_total(&self) -> u64 {
        self.shed.load(Ordering::Relaxed)
    }
    /// Returns current in-flight request count.
    #[must_use]
    pub fn in_flight(&self) -> usize {
        self.busy.load(Ordering::Acquire)
    }
    /// Rotates the 5-second bucket if needed, applies deltas, and returns `(arrivals, admissions)`.
    fn update_window(&self, d_arr: u64, d_adm: u64) -> (u64, u64) {
        let mut w = self
            .window
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let now = window_bucket();
        if w.0 != now {
            *w = (now, 0, 0);
        }
        w.1 += d_arr;
        w.2 += d_adm;
        (w.1, w.2)
    }
    /// Increments the shed counter and returns `None`.
    fn record_shed(&self) -> Option<AdmissionPermit> {
        self.shed.fetch_add(1, Ordering::Relaxed);
        None
    }
    /// Attempts to admit one request immediately without queueing.
    ///
    /// Priority clinical routes bypass pressure shedding and both semaphores; tenant-local
    /// rejections return before counting global arrivals so noisy tenants never poison others.
    pub fn try_admit(
        &self,
        tenant_id: Option<Uuid>,
        is_priority_clinical: bool,
    ) -> Option<AdmissionPermit> {
        let mk = |g, t| AdmissionPermit {
            _global: g,
            _tenant: t,
            busy: Arc::clone(&self.busy),
        };
        if is_priority_clinical {
            self.update_window(1, 1);
            self.busy.fetch_add(1, Ordering::AcqRel);
            return Some(mk(None, None));
        }
        let tp = match tenant_id {
            Some(tid) => match self.tenant_semaphore(tid).try_acquire_owned() {
                Ok(p) => Some(p),
                Err(_) => return self.record_shed(),
            },
            None => None,
        };
        self.update_window(1, 0);
        if self.pressure() >= self.cfg.shed_pressure_threshold {
            return self.record_shed();
        }
        let Ok(gp) = Arc::clone(&self.global).try_acquire_owned() else {
            return self.record_shed();
        };
        self.busy.fetch_add(1, Ordering::AcqRel);
        self.update_window(0, 1);
        Some(mk(Some(gp), tp))
    }
    /// Returns or initializes the bounded per-tenant concurrency semaphore for `tenant_id`.
    fn tenant_semaphore(&self, tenant_id: Uuid) -> Arc<Semaphore> {
        let mut map = self
            .tenants
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let max = self.cfg.per_tenant_concurrency.max(1);
        if map.len() >= MAX_TRACKED_TENANTS && !map.contains_key(&tenant_id) {
            map.retain(|_, s| Arc::strong_count(s) > 1 || s.available_permits() < max);
        }
        Arc::clone(
            map.entry(tenant_id)
                .or_insert_with(|| Arc::new(Semaphore::new(max))),
        )
    }
}

/// Returns the current 5-second rolling window bucket for arrival/admission counters.
fn window_bucket() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() / 5)
}

/// Returns `true` for emergency/life-safety routes that must bypass pressure shedding.
#[must_use]
pub fn is_priority_clinical_path(path: &str) -> bool {
    path == "/api/health"
        || path.starts_with("/api/emergency")
        || path.starts_with("/api/nurse/code-blue")
        || path.starts_with("/api/nurse/vitals")
        || (path.starts_with("/api/bedside/") && path.ends_with("/vitals"))
        || (path.starts_with("/api/opd/encounters/") && path.ends_with("/vitals"))
}

/// Axum middleware enforcing per-tenant concurrency limits and fast 503 load shedding.
pub async fn admission_control_middleware(
    State(ctrl): State<AdmissionController>,
    request: Request,
    next: Next,
) -> Response {
    let tid = request.extensions().get::<Claims>().map(|c| c.tenant_id);
    let Some(permit) = ctrl.try_admit(tid, is_priority_clinical_path(request.uri().path())) else {
        let retry = ctrl.cfg.retry_after_secs;
        let mut resp = (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "server_busy", "message": "Concurrency limit full. Retry shortly.", "retry_after_seconds": retry })),
        ).into_response();
        resp.headers_mut()
            .insert(RETRY_AFTER, HeaderValue::from(retry));
        if let Ok(v) = HeaderValue::from_str(&format!("{:.2}", ctrl.pressure())) {
            resp.headers_mut().insert("x-medbrains-pressure", v);
        }
        return resp;
    };
    next.run(request).await.map(|inner| {
        Body::new(PermitBody {
            inner,
            _permit: permit,
        })
    })
}

/// Parses an environment variable matching `valid`, falling back to `default`.
fn env_or<T: FromStr>(key: &str, default: T, valid: impl Fn(&T) -> bool) -> T {
    std::env::var(key)
        .ok()
        .and_then(|v| v.trim().parse().ok())
        .filter(valid)
        .unwrap_or(default)
}
