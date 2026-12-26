//! Authenticated patient-portal routes (behind `portal::require_patient`).

use axum::{
    Router,
    middleware::from_fn_with_state,
    routing::{get, post, put},
};
use medbrains_server_core::state::AppState;

use super::{
    portal, portal_deliveries, portal_health, portal_privacy, portal_refills, portal_store,
    portal_tele,
};

/// An uploaded prescription arrives base64 in JSON: 8 MB of photo is about
/// 11 MB on the wire.
const STORE_RX_BODY_LIMIT: usize = 12 * 1024 * 1024;

/// Builds the authenticated patient-portal router wrapped in `portal::require_patient`.
pub(super) fn router(state: AppState) -> Router<AppState> {
    crate::bricks::portal(Router::new())
        .route("/api/portal/bills", get(portal::portal_bills))
        .route("/api/portal/lab-reports", get(portal::portal_lab_reports))
        .route(
            "/api/portal/prescriptions",
            get(portal::portal_prescriptions),
        )
        .route("/api/portal/appointments", get(portal::portal_appointments))
        .route("/api/portal/entitlements", get(portal::portal_entitlements))
        .route("/api/portal/refills", get(portal_refills::portal_refills))
        .route(
            "/api/portal/teleconsults",
            get(portal_tele::portal_teleconsults),
        )
        .route(
            "/api/portal/prescriptions/{id}/refill-request",
            post(portal_refills::portal_request_refill),
        )
        .route(
            "/api/portal/prescriptions/{id}/delivery-options",
            get(portal_deliveries::portal_delivery_options),
        )
        .route(
            "/api/portal/deliveries",
            get(portal_deliveries::portal_deliveries),
        )
        .route(
            "/api/portal/deliveries/{id}",
            get(portal_deliveries::portal_delivery),
        )
        .route("/api/portal/privacy", get(portal_privacy::portal_privacy))
        .route(
            "/api/portal/privacy/export",
            get(portal_privacy::portal_export),
        )
        .route(
            "/api/portal/dpdp-consent",
            put(portal_privacy::portal_set_consent),
        )
        .route("/api/portal/health-data", get(portal_health::get_sharing))
        .route(
            "/api/portal/health-data/consent",
            put(portal_health::set_consent),
        )
        .route(
            "/api/portal/health-data/readings",
            post(portal_health::post_readings),
        )
        .route(
            "/api/portal/privacy-requests",
            post(portal_privacy::portal_create_request),
        )
        .merge(store_router())
        .layer(from_fn_with_state(state, portal::require_patient))
}

/// Signed-in pharmacy storefront routes (cart, prescription upload, checkout, orders).
fn store_router() -> Router<AppState> {
    Router::new()
        .route("/api/portal/store/cart", get(portal_store::store_cart))
        .route(
            "/api/portal/store/cart/items/{id}",
            put(portal_store::store_set_quantity),
        )
        .route(
            "/api/portal/store/cart/prescription",
            put(portal_store::store_upload_prescription)
                .layer(axum::extract::DefaultBodyLimit::max(STORE_RX_BODY_LIMIT)),
        )
        .route(
            "/api/portal/store/delivery-options",
            get(portal_store::store_delivery_options),
        )
        .route(
            "/api/portal/store/checkout",
            post(portal_store::store_checkout),
        )
        .route("/api/portal/store/orders", get(portal_store::store_orders))
        .route(
            "/api/portal/store/orders/{id}",
            get(portal_store::store_order),
        )
        .route(
            "/api/portal/store/cart/hold",
            post(portal_store::store_hold_cart),
        )
        .route(
            "/api/portal/store/serviceability",
            get(portal_store::store_serviceability),
        )
        .route(
            "/api/portal/store/orders/{id}/cancel",
            post(portal_store::store_cancel_order),
        )
        .route(
            "/api/portal/store/orders/{id}/returns",
            post(portal_store::store_request_return),
        )
        .route(
            "/api/portal/store/orders/{id}/substitutions/{sid}/consent",
            post(portal_store::store_substitution_consent),
        )
        .route(
            "/api/portal/store/orders/{id}/outside-print",
            post(portal_store::store_outside_print),
        )
        .route(
            "/api/portal/store/prescriptions/{id}/order",
            post(portal_store::store_order_prescription),
        )
}
