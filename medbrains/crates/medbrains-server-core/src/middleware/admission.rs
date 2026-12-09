//! Per-tenant concurrency admission control & fast 503 load shedding (Shopify Little's Law pattern).
//!
//! Protects multi-tenant shared servers (packing 200+ clinics per box) from a single
//! noisy tenant exhausting the Postgres connection pool, while guaranteeing emergency
//! clinical routes bypass pressure shedding.

use std::collections::HashMap;
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicU64, AtomicUsize, Ordering},
};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::{
    Json,
    extract::{Request, State},
    http::{HeaderValue, StatusCode, header::RETRY_AFTER},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde_json::json;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use uuid::Uuid;

use crate::middleware::auth::Claims;

const MAX_TRACKED_TENANTS: usize = 4_096;

/// Limits for global and per-tenant concurrency admission control.
#[derive(Debug, Clone, Copy)]
pub struct AdmissionConfig {
    /// Maximum concurrent in-flight API requests across the entire process.
    pub global_concurrency: usize,
    /// Maximum concurrent in-flight API requests permitted per single tenant.
    pub per_tenant_concurrency: usize,
    /// Little's Law pressure threshold (`0.0..=1.0`) above which non-emergency traffic sheds.
    pub shed_pressure_threshold: f64,
    /// `Retry-After` seconds header returned on `503 Service Unavailable` shedding.
    pub retry_after_secs: u64,
}

impl Default for AdmissionConfig {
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
        Self {
            global_concurrency: read_usize("ADMISSION_MAX_CONCURRENT_GLOBAL", d.global_concurrency),
            per_tenant_concurrency: read_usize(
                "ADMISSION_MAX_CONCURRENT_PER_TENANT",
                d.per_tenant_concurrency,
            ),
            shed_pressure_threshold: std::env::var("ADMISSION_PRESSURE_SHED_THRESHOLD")
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
                .filter(|v| (0.1..=1.0).contains(v))
                .unwrap_or(d.shed_pressure_threshold),
            retry_after_secs: std::env::var("ADMISSION_RETRY_AFTER_SECS")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
                .filter(|&v| v > 0)
                .unwrap_or(d.retry_after_secs),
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
    arrivals: Arc<AtomicU64>,
    admissions: Arc<AtomicU64>,
    window_bucket: Arc<AtomicU64>,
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
    fn drop(&mut self) {
        self.busy.fetch_sub(1, Ordering::AcqRel);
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
            arrivals: Arc::new(AtomicU64::new(0)),
            admissions: Arc::new(AtomicU64::new(0)),
            window_bucket: Arc::new(AtomicU64::new(current_window_bucket())),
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

    /// Computes Shopify's Little's Law pressure metric:
    /// `max(cpu_pressure, (busy / C) * (arrivals / max(1, admissions)))`.
    #[must_use]
    pub fn pressure(&self) -> f64 {
        let cpu = self.cpu_pressure_bps.load(Ordering::Relaxed) as f64 / 10_000.0;
        let busy = self.busy.load(Ordering::Acquire) as f64;
        let cap = self.cfg.global_concurrency.max(1) as f64;
        let arrivals = self.arrivals.load(Ordering::Relaxed).max(1) as f64;
        let admissions = self.admissions.load(Ordering::Relaxed).max(1) as f64;
        let queue_pressure = (busy / cap) * (arrivals / admissions);
        cpu.max(queue_pressure)
    }

    /// Returns total requests shed since process startup.
    #[must_use]
    pub fn shed_total(&self) -> u64 {
        self.shed.load(Ordering::Relaxed)
    }

    /// Attempts to admit one request immediately without queueing.
    ///
    /// Priority clinical routes (`/api/emergency`, `/api/code-blue`, `/api/vitals`, `/api/health`)
    /// bypass pressure shedding and both semaphores so life-safety traffic is never dropped.
    pub fn try_admit(
        &self,
        tenant_id: Option<Uuid>,
        is_priority_clinical: bool,
    ) -> Option<AdmissionPermit> {
        self.rotate_window_if_needed();
        self.arrivals.fetch_add(1, Ordering::Relaxed);
        if is_priority_clinical {
            self.busy.fetch_add(1, Ordering::AcqRel);
            self.admissions.fetch_add(1, Ordering::Relaxed);
            return Some(AdmissionPermit {
                _global: None,
                _tenant: None,
                busy: Arc::clone(&self.busy),
            });
        }
        if self.pressure() >= self.cfg.shed_pressure_threshold {
            self.shed.fetch_add(1, Ordering::Relaxed);
            return None;
        }
        let tenant_permit = if let Some(tid) = tenant_id {
            let sem = self.tenant_semaphore(tid);
            if let Ok(p) = sem.try_acquire_owned() {
                Some(p)
            } else {
                self.shed.fetch_add(1, Ordering::Relaxed);
                return None;
            }
        } else {
            None
        };
        let Ok(global_permit) = Arc::clone(&self.global).try_acquire_owned() else {
            self.shed.fetch_add(1, Ordering::Relaxed);
            return None;
        };
        self.busy.fetch_add(1, Ordering::AcqRel);
        self.admissions.fetch_add(1, Ordering::Relaxed);
        Some(AdmissionPermit {
            _global: Some(global_permit),
            _tenant: tenant_permit,
            busy: Arc::clone(&self.busy),
        })
    }

    /// Resets the rolling 5-second arrival/admission counters when a new window begins.
    fn rotate_window_if_needed(&self) {
        let now_bucket = current_window_bucket();
        let prev = self.window_bucket.load(Ordering::Relaxed);
        if now_bucket != prev
            && self
                .window_bucket
                .compare_exchange(prev, now_bucket, Ordering::AcqRel, Ordering::Relaxed)
                .is_ok()
        {
            self.arrivals.store(0, Ordering::Relaxed);
            self.admissions.store(0, Ordering::Relaxed);
        }
    }

    /// Returns or initializes the bounded per-tenant concurrency semaphore for `tenant_id`.
    fn tenant_semaphore(&self, tenant_id: Uuid) -> Arc<Semaphore> {
        let mut map = self
            .tenants
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if map.len() >= MAX_TRACKED_TENANTS && !map.contains_key(&tenant_id) {
            let max_permits = self.cfg.per_tenant_concurrency.max(1);
            map.retain(|_, sem| sem.available_permits() < max_permits);
        }
        Arc::clone(
            map.entry(tenant_id).or_insert_with(|| {
                Arc::new(Semaphore::new(self.cfg.per_tenant_concurrency.max(1)))
            }),
        )
    }
}

/// Returns the current 5-second rolling window bucket for arrival/admission counters.
fn current_window_bucket() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() / 5)
}

/// Returns `true` for emergency/life-safety routes that must bypass pressure shedding.
#[must_use]
pub fn is_priority_clinical_path(path: &str) -> bool {
    path == "/api/health"
        || path.starts_with("/api/emergency")
        || path.starts_with("/api/code-blue")
        || path.starts_with("/api/vitals")
}

/// Axum middleware enforcing per-tenant concurrency limits and fast 503 load shedding.
pub async fn admission_control_middleware(
    State(ctrl): State<AdmissionController>,
    request: Request,
    next: Next,
) -> Response {
    let tenant_id = request.extensions().get::<Claims>().map(|c| c.tenant_id);
    let priority = is_priority_clinical_path(request.uri().path());
    let Some(_permit) = ctrl.try_admit(tenant_id, priority) else {
        let pressure = format!("{:.2}", ctrl.pressure());
        let mut resp = (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "error": "server_busy",
                "message": "This hospital's concurrency limit or server capacity is temporarily full. Please retry shortly.",
                "retry_after_seconds": ctrl.cfg.retry_after_secs,
            })),
        )
            .into_response();
        resp.headers_mut()
            .insert(RETRY_AFTER, HeaderValue::from(ctrl.cfg.retry_after_secs));
        if let Ok(val) = HeaderValue::from_str(&pressure) {
            resp.headers_mut().insert("x-medbrains-pressure", val);
        }
        return resp;
    };
    next.run(request).await
}

/// Parses a positive `usize` environment variable or returns `default`.
fn read_usize(key: &str, default: usize) -> usize {
    std::env::var(key)
        .ok()
        .and_then(|v| v.trim().parse::<usize>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(default)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Proves Tenant A saturating its slots sheds with None while Tenant B stays unaffected.
    #[test]
    fn noisy_neighbor_isolation_protects_other_tenants() {
        let ctrl = AdmissionController::new(AdmissionConfig {
            global_concurrency: 10,
            per_tenant_concurrency: 2,
            shed_pressure_threshold: 0.95,
            retry_after_secs: 2,
        });
        let tenant_a = Uuid::new_v4();
        let tenant_b = Uuid::new_v4();

        let p1 = ctrl.try_admit(Some(tenant_a), false);
        let p2 = ctrl.try_admit(Some(tenant_a), false);
        assert!(p1.is_some() && p2.is_some());

        // Tenant A's 3rd concurrent request is shed immediately
        assert!(ctrl.try_admit(Some(tenant_a), false).is_none());
        assert_eq!(ctrl.shed_total(), 1);

        // Tenant B is completely unaffected
        let pb = ctrl.try_admit(Some(tenant_b), false);
        assert!(pb.is_some());

        // Dropping p1 frees a slot for Tenant A immediately
        drop(p1);
        assert!(ctrl.try_admit(Some(tenant_a), false).is_some());
    }

    /// Proves Shopify's Little's Law pressure formula triggers shedding and emergency paths bypass it.
    #[test]
    fn pressure_sheds_normal_traffic_but_admits_emergency_routes() {
        let ctrl = AdmissionController::new(AdmissionConfig {
            global_concurrency: 4,
            per_tenant_concurrency: 4,
            shed_pressure_threshold: 0.50,
            retry_after_secs: 2,
        });
        let tid = Uuid::new_v4();
        let _p1 = ctrl.try_admit(Some(tid), false);
        let _p2 = ctrl.try_admit(Some(tid), false);
        assert!(ctrl.pressure() >= 0.50);

        // Normal request shed under pressure
        assert!(ctrl.try_admit(Some(tid), false).is_none());
        // Priority emergency clinical path still admitted
        assert!(is_priority_clinical_path("/api/emergency/triage"));
        assert!(ctrl.try_admit(Some(tid), true).is_some());
    }

    /// Proves Code-Blue and emergency routes are admitted even when global_concurrency is 100% full.
    #[test]
    fn emergency_routes_admit_even_when_global_cap_is_full() {
        let ctrl = AdmissionController::new(AdmissionConfig {
            global_concurrency: 2,
            per_tenant_concurrency: 2,
            shed_pressure_threshold: 1.0,
            retry_after_secs: 2,
        });
        let tid = Uuid::new_v4();
        let _p1 = ctrl.try_admit(Some(tid), false);
        let _p2 = ctrl.try_admit(Some(tid), false);
        assert!(ctrl.try_admit(Some(tid), false).is_none());
        assert!(ctrl.try_admit(Some(tid), true).is_some());
    }
}
