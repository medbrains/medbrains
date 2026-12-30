//! Route registration for the radiology crate.

use axum::routing::{delete, get, post, put};
use medbrains_server_core::state::AppState;

use super::{
    acknowledge_critical_alert, cancel_order, contrast_screening, create_modality, create_order,
    create_radiology_appointment, create_report, delete_modality, dose, dose_summary, drl, exams,
    get_download_package, get_order, get_prior_studies, get_radiology_tat, list_dicom_studies,
    list_modalities, list_orders, list_patient_reports, list_radiology_appointments, pacs_config,
    pregnancy_check, radiation_safety, share, unmatched, update_modality, update_order_status,
    verify_report, viewer,
};

/// Radiology (orders, studies, reports, PACS, dosimetry) authenticated routes.
pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/radiology/orders", get(list_orders).post(create_order))
        .route(
            "/api/radiology/contrast-screening",
            post(contrast_screening),
        )
        .route(
            "/api/radiology/cumulative-dose",
            get(dose_summary::cumulative_dose),
        )
        .route("/api/radiology/orders/{id}", get(get_order))
        .route(
            "/api/radiology/orders/{id}/status",
            put(update_order_status),
        )
        .route("/api/radiology/orders/{id}/cancel", put(cancel_order))
        .route(
            "/api/radiology/patients/{patient_id}/reports",
            get(list_patient_reports),
        )
        .route("/api/radiology/orders/{id}/report", post(create_report))
        .route("/api/radiology/orders/{id}/dose", post(dose::record_dose))
        .route(
            "/api/radiology/unmatched-studies",
            get(unmatched::list_unmatched_studies),
        )
        .route(
            "/api/radiology/unmatched-studies/{id}/link",
            post(unmatched::link_unmatched_study),
        )
        .route(
            "/api/radiology/unmatched-studies/{id}/dismiss",
            post(unmatched::dismiss_unmatched_study),
        )
        .route(
            "/api/radiology/dose-records/{id}/entered-in-error",
            post(dose::mark_dose_entered_in_error),
        )
        .route(
            "/api/radiology/patients/{patient_id}/dose-records",
            get(dose_summary::list_patient_dose_records),
        )
        .route("/api/radiology/reports/{id}/verify", put(verify_report))
        .route(
            "/api/radiology/critical-alerts/{id}/acknowledge",
            put(acknowledge_critical_alert),
        )
        .route(
            "/api/radiology/exams",
            get(exams::list_exams).post(exams::create_exam),
        )
        .route(
            "/api/radiology/exams/{id}",
            put(exams::update_exam).delete(exams::delete_exam),
        )
        .merge(pacs_router())
        .merge(radiation_safety_router())
}

/// Modalities, appointments, PACS/DICOM viewing, and share-link routes.
fn pacs_router() -> axum::Router<AppState> {
    axum::Router::new()
        .route(
            "/api/radiology/modalities",
            get(list_modalities).post(create_modality),
        )
        .route(
            "/api/radiology/modalities/{id}",
            put(update_modality).delete(delete_modality),
        )
        .route(
            "/api/radiology/appointments",
            get(list_radiology_appointments).post(create_radiology_appointment),
        )
        .route("/api/radiology/analytics/tat", get(get_radiology_tat))
        // Radiology Phase 2: PACS
        .route("/api/radiology/dicom-studies", get(list_dicom_studies))
        .route(
            "/api/radiology/dicom-studies/{patient_id}/prior",
            get(get_prior_studies),
        )
        .route("/api/radiology/share-links", post(share::create_share_link))
        .route(
            "/api/radiology/share-links/{id}/revoke",
            post(share::revoke_share_link),
        )
        .route(
            "/api/radiology/dicom-studies/{id}/share-links",
            get(share::list_share_links),
        )
        .route(
            "/api/radiology/dicom-studies/{id}/view",
            post(viewer::open_study_viewer),
        )
        .route("/api/radiology/pacs/ohif/", get(viewer::staff_ohif))
        .route("/api/radiology/pacs/ohif/{*rest}", get(viewer::staff_ohif))
        .route(
            "/api/radiology/pacs/dicom-web/{*rest}",
            get(viewer::staff_dicomweb),
        )
        .route(
            "/api/radiology/pacs-config",
            get(pacs_config::get_pacs_config).put(pacs_config::update_pacs_config),
        )
}

/// Radiation safety, dosimetry, DRL, pregnancy-check, and study-download routes.
fn radiation_safety_router() -> axum::Router<AppState> {
    axum::Router::new()
        .route(
            "/api/radiology/dosimetry",
            get(radiation_safety::list_dosimetry).post(radiation_safety::record_reading),
        )
        .route(
            "/api/radiology/dosimetry/{id}",
            delete(radiation_safety::remove_reading),
        )
        .route(
            "/api/radiology/radiation-equipment",
            get(radiation_safety::list_equipment).put(radiation_safety::save_equipment),
        )
        .route(
            "/api/radiology/orders/{id}/pregnancy-check",
            post(pregnancy_check::record_pregnancy_check),
        )
        .route(
            "/api/radiology/drls",
            get(drl::list_levels).put(drl::save_level),
        )
        .route("/api/radiology/drls/{id}", delete(drl::remove_level))
        .route("/api/radiology/drl-audit", get(drl::drl_audit))
        .route(
            "/api/radiology/download-package/{study_id}",
            get(get_download_package),
        )
}
