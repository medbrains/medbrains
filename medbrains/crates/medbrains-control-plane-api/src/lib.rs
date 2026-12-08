//! Permission-gated Axum HTTP routes for the `MedBrains` Control Plane (CP-1d).

mod infra_adapters;
mod infra_cloud_adapters;

use std::time::{SystemTime, UNIX_EPOCH};

use axum::{
    Extension, Json, Router,
    routing::{get, post},
};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use medbrains_control_plane::{
    infra_pricing::{
        InfraProvider, InfraProviderEstimate, InfraSizingInput, InfraSizingSpec, RegionZone,
        normalize_currency, size_hospital_infra,
    },
    intake::{IntakeProfile, SetupBlueprint, evaluate_intake},
    lease::{
        LEASE_FORMAT_VERSION, LeaseStatus, LeaseVerifyKey, LeaseWatermark, SignedLease,
        verify_lease,
    },
    pricing::{PriceCatalog, PricingQuote, QuoteRequest, calculate_quote},
    sop::{GoLiveReadiness, SopChecklist, StepStatus, generate_setup_checklist},
};
use medbrains_core::permissions::control_plane::{intake, lease, pricing, studio};
use medbrains_kernel::{Claims, require_permission};
use medbrains_server_core::{error::AppError, state::AppState};
use serde::{Deserialize, Serialize};

/// Combined blueprint, DAG checklist, and go-live readiness returned from intake evaluation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IntakeEvaluationResponse {
    pub blueprint: SetupBlueprint,
    pub checklist: SopChecklist,
    pub readiness: GoLiveReadiness,
}

/// Request body for transitioning one step inside an SOP checklist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SopTransitionRequest {
    pub checklist: SopChecklist,
    pub step_id: String,
    pub new_status: StepStatus,
}

/// Updated SOP checklist and computed go-live readiness.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SopTransitionResponse {
    pub checklist: SopChecklist,
    pub readiness: GoLiveReadiness,
}

/// Request body for calculating an itemized 4-axis commercial quote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PricingQuoteRequest {
    pub catalog: PriceCatalog,
    pub request: QuoteRequest,
}

/// Request body for comparing live official infrastructure prices across providers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InfraEstimateRequest {
    pub sizing: InfraSizingInput,
    pub zone: RegionZone,
    pub providers: Vec<InfraProvider>,
    pub currency_code: String,
    pub minor_unit_exponent: u8,
}

/// Live or official-calculator infrastructure estimates returned for a hospital scale profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InfraEstimateResponse {
    pub sizing: InfraSizingSpec,
    pub estimates: Vec<InfraProviderEstimate>,
}

/// Request body for stateless diagnostic inspection of a hybrid PQ `.mblease`.
///
/// This endpoint performs a read-only cryptographic self-consistency check against a caller-supplied
/// release public key and watermark without mutating server watermarks or activating entitlements;
/// evaluation always uses the server's authoritative wall clock.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LeaseVerifyRequest {
    pub signed_lease: SignedLease,
    pub key_ver: u32,
    pub ed25519_pub_b64: String,
    pub ml_dsa_65_pub_b64: String,
    pub watermark: LeaseWatermark,
}

/// Diagnostic verification summary returned when a hybrid `.mblease` passes both signatures.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LeaseVerifyResponse {
    pub status: LeaseStatus,
    pub lease_seq: u64,
    pub revocation_epoch: u64,
    pub brick_count: usize,
    pub verified_at_unix: u64,
    pub diagnostic_only: bool,
}

/// Static capabilities advertised by the Control Plane API surface.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ControlPlaneCapabilities {
    pub api_version: &'static str,
    pub lease_format_version: u8,
    pub hybrid_algorithms: [&'static str; 2],
}

/// Mounts all permission-gated Control Plane endpoints under `/api/control-plane/*`.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/control-plane/capabilities", get(handle_capabilities))
        .route(
            "/api/control-plane/intake/evaluate",
            post(handle_intake_evaluate),
        )
        .route(
            "/api/control-plane/sop/transition",
            post(handle_sop_transition),
        )
        .route(
            "/api/control-plane/pricing/quote",
            post(handle_pricing_quote),
        )
        .route(
            "/api/control-plane/pricing/infrastructure",
            post(handle_infra_estimate),
        )
        .route("/api/control-plane/lease/verify", post(handle_lease_verify))
}

/// Pure helper evaluating an intake profile into its blueprint, SOP DAG, and readiness summary.
///
/// # Errors
/// Returns [`AppError::BadRequest`] when intake bounds or checklist DAG validation fail.
pub fn evaluate_intake_bundle(
    profile: &IntakeProfile,
) -> Result<IntakeEvaluationResponse, AppError> {
    let blueprint = evaluate_intake(profile).map_err(|e| AppError::BadRequest(e.to_string()))?;
    let checklist =
        generate_setup_checklist(&blueprint).map_err(|e| AppError::BadRequest(e.to_string()))?;
    let readiness = checklist.readiness();
    Ok(IntakeEvaluationResponse {
        blueprint,
        checklist,
        readiness,
    })
}

/// Pure helper applying a validated DAG transition to a submitted SOP checklist.
///
/// # Errors
/// Returns [`AppError::BadRequest`] when the graph or step transition is invalid.
pub fn apply_sop_transition(req: SopTransitionRequest) -> Result<SopTransitionResponse, AppError> {
    let mut checklist = req.checklist;
    checklist
        .validate_dag()
        .map_err(|e| AppError::BadRequest(e.to_string()))?;
    checklist
        .transition(&req.step_id, req.new_status)
        .map_err(|e| AppError::BadRequest(e.to_string()))?;
    let readiness = checklist.readiness();
    Ok(SopTransitionResponse {
        checklist,
        readiness,
    })
}

/// Reads the authoritative server Unix timestamp in seconds, failing closed on clock skew.
fn current_unix_secs() -> Result<u64, AppError> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .map_err(|_| AppError::Internal("server clock predates Unix epoch".to_owned()))
}

/// Pure helper decoding verification keys and checking a hybrid PQ `.mblease` at `now_unix`.
///
/// # Errors
/// Returns [`AppError::BadRequest`] on invalid key encoding, signature mismatch, or rollback.
pub fn verify_lease_bundle(
    req: &LeaseVerifyRequest,
    now_unix: u64,
) -> Result<LeaseVerifyResponse, AppError> {
    let ed25519_pub = B64
        .decode(req.ed25519_pub_b64.trim())
        .map_err(|_| AppError::BadRequest("invalid ed25519 public key base64".to_owned()))?;
    let ml_dsa_65_pub = B64
        .decode(req.ml_dsa_65_pub_b64.trim())
        .map_err(|_| AppError::BadRequest("invalid ml-dsa-65 public key base64".to_owned()))?;
    let vk = LeaseVerifyKey {
        key_ver: req.key_ver,
        ed25519_pub,
        ml_dsa_65_pub,
    };
    let status = verify_lease(&req.signed_lease, &vk, &req.watermark, now_unix)
        .map_err(|e| AppError::BadRequest(e.to_string()))?;
    Ok(LeaseVerifyResponse {
        status,
        lease_seq: req.signed_lease.payload.lease_seq,
        revocation_epoch: req.signed_lease.payload.revocation_epoch,
        brick_count: req.signed_lease.payload.bricks.len(),
        verified_at_unix: now_unix,
        diagnostic_only: true,
    })
}

/// `GET /api/control-plane/capabilities` — returns Control Plane API & PQ lease metadata.
async fn handle_capabilities(
    Extension(claims): Extension<Claims>,
) -> Result<Json<ControlPlaneCapabilities>, AppError> {
    require_permission(&claims, studio::VIEW)?;
    Ok(Json(ControlPlaneCapabilities {
        api_version: "cp-1",
        lease_format_version: LEASE_FORMAT_VERSION,
        hybrid_algorithms: ["Ed25519", "ML-DSA-65"],
    }))
}

/// `POST /api/control-plane/intake/evaluate` — evaluates intake and generates setup SOPs.
async fn handle_intake_evaluate(
    Extension(claims): Extension<Claims>,
    Json(profile): Json<IntakeProfile>,
) -> Result<Json<IntakeEvaluationResponse>, AppError> {
    require_permission(&claims, intake::EVALUATE)?;
    Ok(Json(evaluate_intake_bundle(&profile)?))
}

/// `POST /api/control-plane/sop/transition` — verifies/waives an SOP step with DAG enforcement.
async fn handle_sop_transition(
    Extension(claims): Extension<Claims>,
    Json(req): Json<SopTransitionRequest>,
) -> Result<Json<SopTransitionResponse>, AppError> {
    require_permission(&claims, intake::EVALUATE)?;
    Ok(Json(apply_sop_transition(req)?))
}

/// `POST /api/control-plane/pricing/quote` — computes an itemized 4-axis quote.
async fn handle_pricing_quote(
    Extension(claims): Extension<Claims>,
    Json(req): Json<PricingQuoteRequest>,
) -> Result<Json<PricingQuote>, AppError> {
    require_permission(&claims, pricing::QUOTE)?;
    let quote = calculate_quote(&req.catalog, &req.request)
        .map_err(|e| AppError::BadRequest(e.to_string()))?;
    Ok(Json(quote))
}

/// `POST /api/control-plane/pricing/infrastructure` — fetches live official provider estimates.
async fn handle_infra_estimate(
    Extension(claims): Extension<Claims>,
    Json(req): Json<InfraEstimateRequest>,
) -> Result<Json<InfraEstimateResponse>, AppError> {
    require_permission(&claims, pricing::QUOTE)?;
    if !(1..=6).contains(&req.providers.len()) {
        return Err(AppError::BadRequest("providers must be 1..=6".into()));
    }
    if req.minor_unit_exponent > 4 {
        return Err(AppError::BadRequest("minor_unit_exponent > 4".into()));
    }
    let currency =
        normalize_currency(&req.currency_code).map_err(|e| AppError::BadRequest(e.to_string()))?;
    let sizing =
        size_hospital_infra(&req.sizing).map_err(|e| AppError::BadRequest(e.to_string()))?;
    let now_unix = current_unix_secs()?;
    let mut unique = Vec::with_capacity(req.providers.len());
    for p in req.providers {
        if !unique.contains(&p) {
            unique.push(p);
        }
    }
    let futs = unique.into_iter().map(|provider| {
        let region = provider.default_region(req.zone);
        let ctx = infra_adapters::EstimateCtx {
            provider,
            region,
            currency: &currency,
            exponent: req.minor_unit_exponent,
            sizing: &sizing,
            now_unix,
        };
        infra_adapters::estimate_provider(ctx)
    });
    let estimates = futures::future::join_all(futs).await;
    Ok(Json(InfraEstimateResponse { sizing, estimates }))
}

/// `POST /api/control-plane/lease/verify` — diagnostic PQ `.mblease` check using server wall clock.
async fn handle_lease_verify(
    Extension(claims): Extension<Claims>,
    Json(req): Json<LeaseVerifyRequest>,
) -> Result<Json<LeaseVerifyResponse>, AppError> {
    require_permission(&claims, lease::VERIFY)?;
    let now_unix = current_unix_secs()?;
    Ok(Json(verify_lease_bundle(&req, now_unix)?))
}

#[cfg(test)]
#[path = "lib_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "infra_adapters_tests.rs"]
mod infra_adapters_tests;
