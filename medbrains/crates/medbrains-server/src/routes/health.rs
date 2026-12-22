use axum::{Extension, Json, extract::State};
use serde::Serialize;

use crate::middleware::auth::Claims;
use medbrains_core::{permissions, provenance};

use crate::error::AppError;
use crate::middleware::authorization::{authz_context, require_permission};
use crate::state::AppState;

#[derive(Debug, Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub postgres: &'static str,
    pub authz_backend: String,
    pub engine: &'static str,
    pub signature: &'static str,
}

/// `GET /api/health` — checks connectivity to the database.
pub async fn health_check(State(state): State<AppState>) -> Json<HealthResponse> {
    let pg_ok = medbrains_db::pool::health_check(&state.db).await.is_ok();

    let overall = if pg_ok { "ok" } else { "degraded" };

    let authz_backend = state.authz.backend_name().to_owned();

    Json(HealthResponse {
        status: overall,
        postgres: if pg_ok { "connected" } else { "disconnected" },
        authz_backend,
        engine: provenance::ENGINE,
        signature: provenance::SIGNATURE,
    })
}

#[derive(Debug, Serialize)]
pub struct AuthzProbeResponse {
    pub backend: &'static str,
    pub user_id: String,
    pub role: String,
    pub is_bypass: bool,
    pub patient_count: usize,
    pub error: Option<String>,
}

/// `GET /api/debug/authz-probe` — diagnostic: calls list_accessible
/// for `patient` as the current user and reports raw count + error.
/// Bypass roles get count=0 (handled by backend short-circuit).
pub async fn authz_probe(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<AuthzProbeResponse>, AppError> {
    // A diagnostic for operators, not a self-service endpoint. It reports only
    // on the caller, so it leaks nobody else's access — but it names the authz
    // backend and returns raw error strings, and neither belongs in the hands
    // of every authenticated user.
    require_permission(&claims, permissions::admin::system_state::VIEW)?;

    let ctx = authz_context(&claims);
    let result = state
        .authz
        .list_accessible(&ctx, "patient", medbrains_kernel::authz::Relation::Viewer)
        .await;
    let (count, error) = match result {
        Ok(ids) => (ids.len(), None),
        Err(e) => (0, Some(e.to_string())),
    };
    Ok(Json(AuthzProbeResponse {
        backend: state.authz.backend_name(),
        user_id: ctx.user_id.to_string(),
        role: ctx.role.clone(),
        is_bypass: ctx.is_bypass,
        patient_count: count,
        error,
    }))
}
