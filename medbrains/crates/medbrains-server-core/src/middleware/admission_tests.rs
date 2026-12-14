#![cfg(test)]
//! Unit tests for per-tenant concurrency admission control, middleware shedding, and permit lifetime.

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode, header::RETRY_AFTER},
    middleware,
    routing::get,
};
use http_body::Body as HttpBody;
use tower::ServiceExt;
use uuid::Uuid;

use super::{
    AdmissionConfig, AdmissionController, PermitBody, admission_control_middleware,
    is_priority_clinical_path,
};

/// Build a minimal Axum router wrapped with `admission_control_middleware` for middleware tests.
fn test_router(ctrl: AdmissionController) -> Router {
    Router::new()
        .route("/api/patients", get(|| async { "patients-ok" }))
        .route("/api/health", get(|| async { "health-ok" }))
        .route("/api/emergency/triage", get(|| async { "emergency-ok" }))
        .route("/api/nurse/code-blue", get(|| async { "code-blue-ok" }))
        .route("/api/nurse/vitals", get(|| async { "vitals-ok" }))
        .route("/api/bedside/adm1/vitals", get(|| async { "bedside-ok" }))
        .layer(middleware::from_fn_with_state(
            ctrl,
            admission_control_middleware,
        ))
}

/// Proves Tenant A flooding beyond its cap sheds locally without inflating global pressure for Tenant B.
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
    for _ in 0..25 {
        assert!(ctrl.try_admit(Some(tenant_a), false).is_none());
    }
    assert_eq!(ctrl.shed_total(), 25);
    assert!(
        ctrl.pressure() < 0.95,
        "tenant-local sheds must not poison global pressure: {}",
        ctrl.pressure()
    );

    // Tenant B is completely unaffected while 8 global slots remain free.
    let pb = ctrl.try_admit(Some(tenant_b), false);
    assert!(pb.is_some());

    // Dropping p1 frees a slot for Tenant A immediately.
    drop(p1);
    assert!(ctrl.try_admit(Some(tenant_a), false).is_some());
}

/// Proves Little's Law pressure triggers shedding and emergency clinical paths bypass it.
#[test]
fn pressure_sheds_normal_traffic_but_admits_emergency_routes() {
    let ctrl = AdmissionController::new(AdmissionConfig {
        global_concurrency: 4,
        per_tenant_concurrency: 4,
        shed_pressure_threshold: 0.55,
        retry_after_secs: 2,
    });
    let tid = Uuid::new_v4();
    let (_p1, _p2) = (
        ctrl.try_admit(Some(tid), false),
        ctrl.try_admit(Some(tid), false),
    );
    assert!(_p1.is_some() && _p2.is_some() && ctrl.pressure() >= 0.50);
    assert!(ctrl.try_admit(Some(tid), false).is_none());
    for ok_path in [
        "/api/health",
        "/api/emergency/triage",
        "/api/nurse/code-blue",
        "/api/nurse/vitals",
        "/api/bedside/123/vitals",
        "/api/opd/encounters/123/vitals",
    ] {
        assert!(is_priority_clinical_path(ok_path));
    }
    assert!(!is_priority_clinical_path("/api/patients"));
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

/// Proves `set_cpu_pressure` clamps ratios to `[0.0, 1.0]` and triggers pressure shedding.
#[test]
fn cpu_pressure_clamps_and_drives_shedding() {
    let ctrl = AdmissionController::new(AdmissionConfig {
        global_concurrency: 10,
        per_tenant_concurrency: 10,
        shed_pressure_threshold: 0.85,
        retry_after_secs: 3,
    });
    ctrl.set_cpu_pressure(1.5);
    assert!((ctrl.pressure() - 1.0).abs() < 0.001);
    assert!(ctrl.try_admit(None, false).is_none());

    ctrl.set_cpu_pressure(-0.5);
    assert!(ctrl.pressure() < 0.01);
    assert!(ctrl.try_admit(None, false).is_some());
}

/// Proves `PermitBody` holds the admission permit until the wrapped response body is dropped.
#[test]
fn permit_body_holds_permit_until_response_stream_drops() -> Result<(), &'static str> {
    let ctrl = AdmissionController::new(AdmissionConfig {
        global_concurrency: 4,
        per_tenant_concurrency: 1,
        shed_pressure_threshold: 0.95,
        retry_after_secs: 2,
    });
    let tid = Uuid::new_v4();
    let permit = ctrl.try_admit(Some(tid), false).ok_or("first permit")?;
    let wrapped = Body::new(PermitBody {
        inner: Body::from("streaming-payload"),
        _permit: permit,
    });
    assert_eq!(ctrl.in_flight(), 1);
    assert!(wrapped.size_hint().exact().is_some());
    assert!(ctrl.try_admit(Some(tid), false).is_none());

    drop(wrapped);
    assert_eq!(ctrl.in_flight(), 0);
    assert!(ctrl.try_admit(Some(tid), false).is_some());
    Ok(())
}

/// Proves Axum middleware returns 503 + Retry-After + x-medbrains-pressure when saturated,
/// while emergency/health routes still return 200 and permits stay held until response drop.
#[tokio::test]
async fn middleware_returns_503_with_headers_and_preserves_permit_for_response_body()
-> Result<(), Box<dyn std::error::Error>> {
    let ctrl = AdmissionController::new(AdmissionConfig {
        global_concurrency: 1,
        per_tenant_concurrency: 1,
        shed_pressure_threshold: 0.95,
        retry_after_secs: 4,
    });
    let app = test_router(ctrl.clone());
    let req = |u: &str| Request::builder().uri(u).body(Body::empty());
    let res1 = app.clone().oneshot(req("/api/patients")?).await?;
    assert!(res1.status() == StatusCode::OK && ctrl.in_flight() == 1);
    let res2 = app.clone().oneshot(req("/api/patients")?).await?;
    assert_eq!(res2.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        res2.headers()
            .get(RETRY_AFTER)
            .and_then(|v| v.to_str().ok()),
        Some("4")
    );
    assert!(res2.headers().contains_key("x-medbrains-pressure"));
    for path in [
        "/api/health",
        "/api/emergency/triage",
        "/api/nurse/code-blue",
        "/api/nurse/vitals",
        "/api/bedside/adm1/vitals",
    ] {
        assert_eq!(
            app.clone().oneshot(req(path)?).await?.status(),
            StatusCode::OK
        );
    }

    // Dropping res1 releases the permit so normal traffic resumes immediately.
    drop(res1);
    assert_eq!(ctrl.in_flight(), 0);
    let res3 = app
        .oneshot(
            Request::builder()
                .uri("/api/patients")
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(res3.status(), StatusCode::OK);
    Ok(())
}

/// Proves default config values and `from_env` construct a working controller.
#[test]
fn default_config_and_from_env_construct_valid_controller() {
    let cfg = AdmissionConfig::default();
    assert_eq!(
        (
            cfg.global_concurrency,
            cfg.per_tenant_concurrency,
            cfg.retry_after_secs
        ),
        (256, 32, 2)
    );
    assert!((cfg.shed_pressure_threshold - 0.90).abs() < f64::EPSILON);
    let ctrl = AdmissionController::from_env();
    let permit = ctrl.try_admit(None, false);
    assert!(permit.is_some() && ctrl.in_flight() == 1);
    drop(permit);
    assert_eq!(ctrl.in_flight(), 0);
}

/// Proves tenant semaphore cache eviction preserves semaphores held by active or cloned callers.
#[test]
fn tenant_semaphore_eviction_preserves_active_tenants() {
    let ctrl = AdmissionController::new(AdmissionConfig {
        global_concurrency: 100,
        per_tenant_concurrency: 1,
        shed_pressure_threshold: 0.99,
        retry_after_secs: 2,
    });
    let active_tenant = Uuid::new_v4();
    let _active_permit = ctrl.try_admit(Some(active_tenant), false);
    assert!(_active_permit.is_some());

    // Register 4,100 idle tenants to trigger bounded cache cleanup at MAX_TRACKED_TENANTS.
    for _ in 0..4_100 {
        let idle_tid = Uuid::new_v4();
        let p = ctrl.try_admit(Some(idle_tid), false);
        drop(p);
    }

    // The active tenant's semaphore must still enforce its per-tenant cap of 1.
    assert!(ctrl.try_admit(Some(active_tenant), false).is_none());
    drop(_active_permit);
    assert!(ctrl.try_admit(Some(active_tenant), false).is_some());
}

/// Proves middleware isolates per-tenant 503 responses when authenticated `Claims` are present.
#[tokio::test]
async fn middleware_isolates_noisy_tenant_using_claims_extension()
-> Result<(), Box<dyn std::error::Error>> {
    use crate::middleware::auth::Claims;
    let ctrl = AdmissionController::new(AdmissionConfig {
        global_concurrency: 10,
        per_tenant_concurrency: 1,
        shed_pressure_threshold: 0.95,
        retry_after_secs: 2,
    });
    let app = test_router(ctrl.clone());
    let mk_req = |tenant_id: Uuid| -> Result<Request<Body>, axum::http::Error> {
        let mut req = Request::builder()
            .uri("/api/patients")
            .body(Body::empty())?;
        req.extensions_mut().insert(Claims {
            sub: Uuid::new_v4(),
            tenant_id,
            role: "doctor".to_owned(),
            permissions: Vec::new(),
            department_ids: Vec::new(),
            perm_version: 0,
            paired_device_id: None,
            act: None,
            exp: usize::MAX,
        });
        Ok(req)
    };
    let ta = Uuid::new_v4();
    let tb = Uuid::new_v4();
    let r_a1 = app.clone().oneshot(mk_req(ta)?).await?;
    assert_eq!(r_a1.status(), StatusCode::OK);
    let r_a2 = app.clone().oneshot(mk_req(ta)?).await?;
    assert_eq!(r_a2.status(), StatusCode::SERVICE_UNAVAILABLE);
    let r_b1 = app.clone().oneshot(mk_req(tb)?).await?;
    assert_eq!(r_b1.status(), StatusCode::OK);
    drop(r_a1);
    drop(r_b1);
    assert_eq!(ctrl.in_flight(), 0);
    Ok(())
}

/// Proves priority clinical routes bypass pressure shedding even when CPU pressure is 1.0.
#[test]
fn priority_routes_bypass_max_cpu_pressure() {
    let cfg = AdmissionConfig {
        global_concurrency: 2,
        per_tenant_concurrency: 1,
        shed_pressure_threshold: 0.50,
        retry_after_secs: 2,
    };
    let ctrl = AdmissionController::new(cfg);
    ctrl.set_cpu_pressure(1.0);
    assert!(ctrl.try_admit(None, false).is_none());
    let p = ctrl.try_admit(None, true);
    assert!(p.is_some() && ctrl.in_flight() == 1);
    drop(p);
    assert_eq!(ctrl.in_flight(), 0);
    ctrl.set_cpu_pressure(0.0);
    assert!(ctrl.pressure() < 0.01);
    let p2 = ctrl.try_admit(None, false);
    assert!(p2.is_some());
    drop(p2);
    assert_eq!(ctrl.in_flight(), 0);
}
