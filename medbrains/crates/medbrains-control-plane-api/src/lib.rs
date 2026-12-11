//! Permission-gated Axum HTTP routes for the `MedBrains` Control Plane (CP-1d).

mod infra_adapters;
mod infra_cloud_adapters;

use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use axum::{
    Extension, Json, Router,
    extract::State,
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
use medbrains_kernel::{Actor, Claims, require_permission};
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

/// Secret key holding the server's trusted JSON array of `.mblease` release public keys.
pub const LEASE_VERIFY_KEYS_SECRET: &str = "CONTROL_PLANE_LEASE_VERIFY_KEYS_JSON";
/// `tenant_settings` path holding the tenant's persisted anti-rollback lease watermark.
pub const LEASE_WATERMARK_SETTING: &str = "control_plane/lease_watermark";
/// Server-held registry of trusted `.mblease` public keys indexed by `key_ver`.
pub type LeaseKeyRegistry = BTreeMap<u32, LeaseVerifyKey>;

/// Request body for server-anchored verification of a hybrid PQ `.mblease`.
/// Keys, watermarks, and wall clock come solely from server state; caller fields are ignored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LeaseVerifyRequest {
    pub signed_lease: SignedLease,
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

#[derive(Debug, Deserialize)]
struct TrustedKeyEntry {
    key_ver: u32,
    ed25519_pub_b64: String,
    ml_dsa_65_pub_b64: String,
}

/// Decodes a JSON array of server-trusted `.mblease` public keys, failing closed on errors.
///
/// # Errors
/// Returns [`AppError::ServiceUnavailable`] if empty, or [`AppError::Internal`] on corrupt entries.
pub fn parse_key_registry(raw_json: &str) -> Result<LeaseKeyRegistry, AppError> {
    let bad = |m: &str| AppError::Internal(m.to_owned());
    let raw = raw_json.trim();
    let entries: Vec<TrustedKeyEntry> = if raw.is_empty() {
        Vec::new()
    } else {
        serde_json::from_str(raw).map_err(|_| bad("invalid lease key registry"))?
    };
    if entries.is_empty() {
        return Err(AppError::ServiceUnavailable(
            "lease key registry unset".into(),
        ));
    }
    let dec = |s: &str| {
        B64.decode(s.trim())
            .ok()
            .filter(|b| !b.is_empty())
            .ok_or_else(|| bad("bad key"))
    };
    let mut keys = BTreeMap::new();
    for e in entries {
        let vk = LeaseVerifyKey {
            key_ver: e.key_ver,
            ed25519_pub: dec(&e.ed25519_pub_b64)?,
            ml_dsa_65_pub: dec(&e.ml_dsa_65_pub_b64)?,
        };
        if vk.key_ver == 0 || keys.insert(vk.key_ver, vk).is_some() {
            return Err(bad("invalid or duplicate key_ver"));
        }
    }
    Ok(keys)
}

/// Parses an optional persisted watermark JSON document, failing closed on corruption.
///
/// # Errors
/// Returns [`AppError::Internal`] if a stored watermark cannot be deserialized.
pub fn parse_server_watermark(
    stored: Option<serde_json::Value>,
) -> Result<LeaseWatermark, AppError> {
    stored
        .map(serde_json::from_value)
        .transpose()
        .map(Option::unwrap_or_default)
        .map_err(|_| AppError::Internal("corrupt lease watermark".into()))
}

/// Verifies a hybrid PQ `.mblease` strictly against server-held keys, watermark, and `now_unix`.
///
/// This check is read-only (`diagnostic_only: true`): it does not activate entitlements or
/// advance persisted watermarks.
///
/// # Errors
/// Returns [`AppError::BadRequest`] on untrusted `key_ver`, invalid signature, or rollback.
pub fn verify_lease_trusted(
    signed_lease: &SignedLease,
    registry: &LeaseKeyRegistry,
    watermark: &LeaseWatermark,
    now_unix: u64,
) -> Result<LeaseVerifyResponse, AppError> {
    let ver = signed_lease.signatures.key_ver;
    let vk = registry
        .get(&ver)
        .ok_or_else(|| AppError::BadRequest(format!("untrusted lease key version: {ver}")))?;
    let status = verify_lease(signed_lease, vk, watermark, now_unix)
        .map_err(|e| AppError::BadRequest(e.to_string()))?;
    Ok(LeaseVerifyResponse {
        status,
        lease_seq: signed_lease.payload.lease_seq,
        revocation_epoch: signed_lease.payload.revocation_epoch,
        brick_count: signed_lease.payload.bricks.len(),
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

/// `POST /api/control-plane/lease/verify` — verifies a hybrid PQ `.mblease` against
/// server-held release keys, persisted tenant watermark, and the server wall clock.
async fn handle_lease_verify(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(req): Json<LeaseVerifyRequest>,
) -> Result<Json<LeaseVerifyResponse>, AppError> {
    require_permission(&claims, lease::VERIFY)?;
    let Ok(raw) = state.secret_resolver.get(LEASE_VERIFY_KEYS_SECRET).await else {
        return Err(AppError::ServiceUnavailable(
            "lease key registry unset".into(),
        ));
    };
    let registry = parse_key_registry(&raw)?;
    let actor = Actor::from_claims(&claims);
    let stored = medbrains_kernel::work::<_, AppError, _>(&state.db, actor, async |tx| {
        Ok(medbrains_kernel::config::get(tx, LEASE_WATERMARK_SETTING).await?)
    })
    .await?;
    let wm = parse_server_watermark(stored)?;
    let res = verify_lease_trusted(&req.signed_lease, &registry, &wm, current_unix_secs()?)?;
    Ok(Json(res))
}

#[cfg(test)]
#[path = "lib_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "infra_adapters_tests.rs"]
mod infra_adapters_tests;
