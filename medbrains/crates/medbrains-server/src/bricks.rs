//! The routes of every brick other than Registration, OPD and Pharmacy.
//!
//! One block per brick, so that each can sit behind its brick's cargo feature
//! and a server can be built with only the bricks a hospital picked
//! (docs/decisions/2026-12-02-brick-cargo-features.md).

use axum::routing::post;
use medbrains_payment_gateway as pg;
use medbrains_server_core::middleware::entitlement::gated;
use medbrains_server_core::state::AppState;

/// A router of the server's state.
type Routes = axum::Router<AppState>;

/// The public routes (no user session) of those bricks.
pub(crate) fn public(r: Routes) -> Routes {
    // NHCX gateway callbacks are authenticated by the gateway's RS256 JWT; the
    // client IP feeds the hospital's optional callback allow-list. Payment
    // provider webhooks are called by the provider, with no session.
    let r = r
        .merge(medbrains_nhcx_callback::public_router())
        .route("/api/webhooks/razorpay", post(pg::razorpay_webhook))
        .route("/api/webhooks/cashfree", post(pg::cashfree_webhook))
        .route("/api/webhooks/razorpayx", post(pg::razorpayx_webhook))
        .route("/api/webhooks/phonepe", post(pg::phonepe_webhook))
        .route("/api/webhooks/payu", post(pg::payu_webhook))
        .route("/api/webhooks/ccavenue", post(pg::ccavenue_webhook));
    // ABDM gateway callbacks (HIP, by the HFR facility ID in X-HIP-ID; HIU, by
    // X-HIU-ID, and the HIPs' data push to us), each authenticated by the
    // gateway's JWT, never by a user session.
    let r = r
        .merge(crate::routes::abdm::hip::public_router())
        .merge(crate::routes::abdm::hiu::public_router())
        .route(
            "/api/abdm/gateway/callback",
            post(crate::routes::abdm::hip_relay::receive_callback),
        );
    // UHI calls from patient apps, each signed, naming its hospital by the
    // subscriber ID in the path.
    let r = r.merge(crate::routes::uhi::public_router());
    // The hospital's own "contact us" form. Off unless the tenant turns it on,
    // and 404 either way so this cannot enumerate who runs MedBrains.
    let r = r.merge(medbrains_marketing::public_router());
    radiology_viewer(r)
}

/// A shared study, opened by its recipient: the token is the whole
/// credential, scoped to one study, expiring, and every open audited.
fn radiology_viewer(r: Routes) -> Routes {
    use axum::routing::get;
    use medbrains_radiology::share_public;
    r.route(
        "/api/public/radiology/viewer/{token}",
        get(share_public::validate_share_link),
    )
    .route(
        "/api/public/radiology/share/{token}/code",
        post(share_public::send_share_code),
    )
    .route(
        "/api/public/radiology/share/{token}/verify",
        post(share_public::verify_share_code),
    )
    .route(
        "/api/public/radiology/share/{token}/ohif/",
        get(share_public::public_ohif_index),
    )
    .route(
        "/api/public/radiology/share/{token}/ohif/{*rest}",
        get(share_public::public_ohif),
    )
    .route(
        "/api/public/radiology/share/{token}/dicom-web/{*rest}",
        get(share_public::public_dicomweb),
    )
}

/// The patient portal routes of those bricks.
pub(crate) fn portal(r: Routes) -> Routes {
    r.route(
        "/api/portal/bills/{id}/pay",
        post(crate::routes::portal_pay::portal_pay_bill),
    )
}

/// The signed-in routes of those bricks.
pub(crate) fn protected(r: Routes, state: &AppState) -> Routes {
    let r = r
        .merge(gated("billing", medbrains_billing::router(), state))
        .merge(medbrains_payment_gateway::router())
        .merge(medbrains_nhcx_callback::router())
        .merge(medbrains_doctor_packages::router())
        .merge(gated("billing", medbrains_doctor_payouts::router(), state))
        .merge(gated(
            "billing",
            medbrains_patient_packages::router(),
            state,
        ));
    let r = r.merge(gated("lab", medbrains_lab::router(), state));
    let r = r.merge(medbrains_radiology::router());
    let r = r.merge(crate::routes::uhi::staff_router());
    let r = r
        .merge(gated("ipd", medbrains_ipd::router(), state))
        .merge(gated("ipd", medbrains_ipd_post_discharge::router(), state))
        .merge(medbrains_clinical_ops::router())
        .merge(medbrains_vte::router())
        .merge(medbrains_case_sheet_scan::router())
        .merge(medbrains_mrd::router());
    let r = r
        .merge(medbrains_nursing::router())
        .merge(gated("nursing", medbrains_nursing::station_router(), state))
        .merge(medbrains_clinical_offline::router());
    let r = r
        .merge(medbrains_emergency::router())
        .merge(medbrains_ambulance::router());
    let r = r
        .merge(medbrains_ot::router())
        .merge(medbrains_cssd::router());
    let r = r.merge(medbrains_blood_bank::router());
    let r = r.merge(medbrains_diet::router());
    operations(specialties(r), state)
}

/// The specialty, outreach and not-yet-brick routes.
fn specialties(r: Routes) -> Routes {
    let r = r.merge(medbrains_specialty::router());
    let r = r.merge(medbrains_specialty_interventional::router());
    let r = r
        .merge(medbrains_specialty_other::router())
        .merge(medbrains_microsite::router());
    let r = r.merge(medbrains_home_health::router());
    let r = r.merge(medbrains_community_health::router());
    let r = r.merge(medbrains_camp::router());
    let r = r.merge(medbrains_research::router());
    r.merge(medbrains_marketing::router())
}

/// The back-office brick routes: stores, people, reports, flows.
fn operations(r: Routes, state: &AppState) -> Routes {
    let r = r
        .merge(gated("inventory", medbrains_indent::router(), state))
        .merge(gated("inventory", medbrains_bme::router(), state))
        .merge(medbrains_materials::router())
        .merge(medbrains_materials::ops::router())
        .merge(medbrains_assets::router());
    let r = r
        .merge(medbrains_hr::router())
        .merge(gated("hr", medbrains_hrms_gateway::router(), state))
        .merge(gated("hr", medbrains_payroll::router(), state))
        .merge(gated("hr", medbrains_lms::router(), state));
    let r = r
        .merge(gated(
            "reports",
            medbrains_reports::nabh_indicators::router(),
            state,
        ))
        .merge(gated(
            "reports",
            medbrains_reports::analytics::router(),
            state,
        ))
        .merge(gated(
            "reports",
            medbrains_reports::reports::router(),
            state,
        ))
        .merge(medbrains_analytics::router());
    r.merge(medbrains_flow::router())
        .merge(medbrains_sop_flows::router())
}
