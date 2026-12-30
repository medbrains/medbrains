//! HTTP endpoints for RCM pricing, package variance, and government scheme tariffs
//! (`MB-276`, `MB-280`, `MB-281`).

use axum::{Extension, Json, Router, routing::post};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use medbrains_core::permissions;
use medbrains_kernel::require_permission;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};

use super::package_variance::{
    IpdPackageSpec, PackageVarianceReport, PostedPackageLine, evaluate_package_variance,
};
use super::room_tier_pricing::{RoomTierPriceQuote, RoomTierRule, resolve_room_tier_price};
use super::scheme_tariffs::{
    GovtSchemeKind, MultiProcedurePolicy, SchemeTariffEntry, compute_multi_procedure_payable,
    parse_scheme_tariff_csv,
};

/// Request body for `POST /api/billing/room-tier-quote`.
#[derive(Debug, Deserialize)]
pub struct RoomTierQuoteRequest {
    pub base_rate: Decimal,
    pub charge_group: String,
    pub active_room_category: String,
    pub rules: Vec<RoomTierRule>,
}

/// Request body for `POST /api/billing/packages/variance`.
#[derive(Debug, Deserialize)]
pub struct PackageVarianceRequest {
    pub spec: IpdPackageSpec,
    pub posted_lines: Vec<PostedPackageLine>,
    pub actual_los_days: u32,
}

/// Request body for `POST /api/billing/schemes/parse-csv`.
#[derive(Debug, Deserialize)]
pub struct SchemeCsvParseRequest {
    pub scheme: GovtSchemeKind,
    pub is_nabh_accredited: bool,
    pub csv_input: String,
}

/// Response body for `POST /api/billing/schemes/parse-csv`.
#[derive(Debug, Serialize)]
pub struct SchemeCsvParseResponse {
    pub parsed_count: usize,
    pub entries: Vec<SchemeTariffEntry>,
}

/// Request body for `POST /api/billing/schemes/multi-procedure`.
#[derive(Debug, Deserialize)]
pub struct MultiProcedureRequest {
    pub procedure_rates: Vec<Decimal>,
    #[serde(default)]
    pub policy: MultiProcedurePolicy,
}

/// Response body for `POST /api/billing/schemes/multi-procedure`.
#[derive(Debug, Serialize)]
pub struct MultiProcedureResponse {
    pub total_payable: Decimal,
    pub procedure_count: usize,
}

/// `POST /api/billing/room-tier-quote` — resolve room-category differential tariff (`MB-276`).
///
/// # Errors
/// Returns `403` without `billing.invoices.list`.
pub async fn quote_room_tier_price(
    Extension(claims): Extension<Claims>,
    Json(body): Json<RoomTierQuoteRequest>,
) -> Result<Json<RoomTierPriceQuote>, AppError> {
    require_permission(&claims, permissions::billing::invoices::LIST)?;
    let quote = resolve_room_tier_price(
        body.base_rate,
        &body.charge_group,
        &body.active_room_category,
        &body.rules,
    );
    Ok(Json(quote))
}

/// `POST /api/billing/packages/variance` — evaluate IPD package inclusions & variance (`MB-280`).
///
/// # Errors
/// Returns `403` without `billing.invoices.list`.
pub async fn compute_package_variance_handler(
    Extension(claims): Extension<Claims>,
    Json(body): Json<PackageVarianceRequest>,
) -> Result<Json<PackageVarianceReport>, AppError> {
    require_permission(&claims, permissions::billing::invoices::LIST)?;
    let report = evaluate_package_variance(&body.spec, &body.posted_lines, body.actual_los_days);
    Ok(Json(report))
}

/// `POST /api/billing/schemes/parse-csv` — parse PM-JAY/CGHS/ECHS/state tariff CSV (`MB-281`).
///
/// # Errors
/// Returns `403` without `billing.invoices.create`.
pub async fn parse_scheme_csv_handler(
    Extension(claims): Extension<Claims>,
    Json(body): Json<SchemeCsvParseRequest>,
) -> Result<Json<SchemeCsvParseResponse>, AppError> {
    require_permission(&claims, permissions::billing::invoices::CREATE)?;
    let entries = parse_scheme_tariff_csv(&body.csv_input, body.scheme, body.is_nabh_accredited);
    let parsed_count = entries.len();
    Ok(Json(SchemeCsvParseResponse {
        parsed_count,
        entries,
    }))
}

/// `POST /api/billing/schemes/multi-procedure` — cascading multi-procedure payable (`MB-281`).
///
/// # Errors
/// Returns `403` without `billing.invoices.list`.
pub async fn multi_procedure_payable_handler(
    Extension(claims): Extension<Claims>,
    Json(body): Json<MultiProcedureRequest>,
) -> Result<Json<MultiProcedureResponse>, AppError> {
    require_permission(&claims, permissions::billing::invoices::LIST)?;
    let total_payable = compute_multi_procedure_payable(&body.procedure_rates, &body.policy);
    Ok(Json(MultiProcedureResponse {
        total_payable,
        procedure_count: body.procedure_rates.len(),
    }))
}

/// Sub-router mounting RCM pricing, package variance, and scheme tariff routes.
pub fn rcm_routes() -> Router<AppState> {
    Router::new()
        .route("/api/billing/room-tier-quote", post(quote_room_tier_price))
        .route(
            "/api/billing/packages/variance",
            post(compute_package_variance_handler),
        )
        .route(
            "/api/billing/schemes/parse-csv",
            post(parse_scheme_csv_handler),
        )
        .route(
            "/api/billing/schemes/multi-procedure",
            post(multi_procedure_payable_handler),
        )
}
