//! Authenticated patient-portal routes (behind `portal::require_patient`).

use axum::{
    Router,
    extract::DefaultBodyLimit,
    middleware::from_fn_with_state,
    routing::{get, post, put},
};
use medbrains_server_core::state::AppState;

use super::{
    portal, portal_deliveries as pd, portal_health as ph, portal_privacy as pp,
    portal_refills as pr, portal_store as ps, portal_tele as pt,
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
        .route("/api/portal/refills", get(pr::portal_refills))
        .route("/api/portal/teleconsults", get(pt::portal_teleconsults))
        .route(
            "/api/portal/prescriptions/{id}/refill-request",
            post(pr::portal_request_refill),
        )
        .route(
            "/api/portal/prescriptions/{id}/delivery-options",
            get(pd::portal_delivery_options),
        )
        .route("/api/portal/deliveries", get(pd::portal_deliveries))
        .route("/api/portal/deliveries/{id}", get(pd::portal_delivery))
        .route("/api/portal/privacy", get(pp::portal_privacy))
        .route("/api/portal/privacy/export", get(pp::portal_export))
        .route("/api/portal/dpdp-consent", put(pp::portal_set_consent))
        .route("/api/portal/health-data", get(ph::get_sharing))
        .route("/api/portal/health-data/consent", put(ph::set_consent))
        .route("/api/portal/health-data/readings", post(ph::post_readings))
        .route(
            "/api/portal/privacy-requests",
            post(pp::portal_create_request),
        )
        .merge(store_router())
        .layer(from_fn_with_state(state, portal::require_patient))
}

/// Signed-in pharmacy storefront routes (cart, prescription upload, checkout, orders).
fn store_router() -> Router<AppState> {
    Router::new()
        .route("/api/portal/store/cart", get(ps::store_cart))
        .route(
            "/api/portal/store/cart/items/{id}",
            put(ps::store_set_quantity),
        )
        .route(
            "/api/portal/store/cart/prescription",
            put(ps::store_upload_prescription).layer(DefaultBodyLimit::max(STORE_RX_BODY_LIMIT)),
        )
        .route(
            "/api/portal/store/delivery-options",
            get(ps::store_delivery_options),
        )
        .route("/api/portal/store/checkout", post(ps::store_checkout))
        .route("/api/portal/store/orders", get(ps::store_orders))
        .route("/api/portal/store/orders/{id}", get(ps::store_order))
        .route("/api/portal/store/cart/hold", post(ps::store_hold_cart))
        .route(
            "/api/portal/store/serviceability",
            get(ps::store_serviceability),
        )
        .route(
            "/api/portal/store/orders/{id}/cancel",
            post(ps::store_cancel_order),
        )
        .route(
            "/api/portal/store/orders/{id}/returns",
            post(ps::store_request_return),
        )
        .route(
            "/api/portal/store/orders/{id}/substitutions/{sid}/consent",
            post(ps::store_substitution_consent),
        )
        .route(
            "/api/portal/store/orders/{id}/outside-print",
            post(ps::store_outside_print),
        )
        .route(
            "/api/portal/store/prescriptions/{id}/order",
            post(ps::store_order_prescription),
        )
}
