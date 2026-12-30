//! Route registration for the indent and store-requisition crate.

use axum::routing::{get, post, put};
use medbrains_server_core::state::AppState;

use super::{
    abc_analysis, acknowledge_alert, approve_requisition, cancel_requisition, check_reorder_alerts,
    compliance_report, consumption_analysis, create_catalog_item, create_condemnation,
    create_reorder_indent, create_requisition, create_stock_movement, dead_stock_report,
    department_issue, fsn_analysis, get_requisition, implants, inventory_valuation,
    issue_requisition, issue_to_patient, list_catalog, list_condemnations, list_consignment_stock,
    list_implant_registry, list_patient_consumables, list_reorder_alerts, list_requisitions,
    list_stock_movements, purchase_consumption_trend, record_consignment_usage, reject_requisition,
    return_to_store, submit_requisition, update_catalog_item, update_condemnation_status,
    update_implant_entry, ved_analysis,
};

/// Indent / store requisition routes.
pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route(
            "/api/indent/requisitions",
            get(list_requisitions).post(create_requisition),
        )
        .route("/api/indent/requisitions/{id}", get(get_requisition))
        .route(
            "/api/indent/requisitions/{id}/submit",
            put(submit_requisition),
        )
        .route(
            "/api/indent/requisitions/{id}/approve",
            put(approve_requisition),
        )
        .route(
            "/api/indent/requisitions/{id}/reject",
            put(reject_requisition),
        )
        .route(
            "/api/indent/requisitions/{id}/issue",
            put(issue_requisition),
        )
        .route(
            "/api/indent/requisitions/{id}/cancel",
            put(cancel_requisition),
        )
        .route(
            "/api/indent/catalog",
            get(list_catalog).post(create_catalog_item),
        )
        .route("/api/indent/catalog/{id}", put(update_catalog_item))
        .route(
            "/api/indent/stock/movements",
            get(list_stock_movements).post(create_stock_movement),
        )
        // ── Indent Analytics ─────────────────────────────
        .route(
            "/api/indent/analytics/consumption",
            get(consumption_analysis),
        )
        .route("/api/indent/analytics/dead-stock", get(dead_stock_report))
        .route(
            "/api/indent/analytics/purchase-vs-consumption",
            get(purchase_consumption_trend),
        )
        .route("/api/indent/analytics/valuation", get(inventory_valuation))
        .route("/api/indent/analytics/compliance", get(compliance_report))
        .route("/api/indent/analytics/fsn", get(fsn_analysis))
        .route("/api/indent/analytics/abc", get(abc_analysis))
        .route("/api/indent/analytics/ved", get(ved_analysis))
        .merge(store_ops_router())
}

/// Store issues, consignment, implant registry, condemnation, and reorder alert routes.
fn store_ops_router() -> axum::Router<AppState> {
    axum::Router::new()
        // ── Indent Store Ops ─────────────────────────────
        .route("/api/indent/department-issues", post(department_issue))
        .route(
            "/api/indent/patient-consumables",
            get(list_patient_consumables).post(issue_to_patient),
        )
        .route("/api/indent/returns", post(return_to_store))
        .route("/api/indent/consignment-stock", get(list_consignment_stock))
        .route(
            "/api/indent/consignment-usage",
            post(record_consignment_usage),
        )
        // ── Indent Assets & Implants ─────────────────────
        .route(
            "/api/indent/implant-registry",
            get(list_implant_registry).post(implants::create_implant_entry),
        )
        .route(
            "/api/indent/implant-registry/{id}",
            put(update_implant_entry),
        )
        .route(
            "/api/indent/condemnations",
            get(list_condemnations).post(create_condemnation),
        )
        .route(
            "/api/indent/condemnations/{id}/status",
            put(update_condemnation_status),
        )
        // ── Indent Reorder Alerts ────────────────────────
        .route(
            "/api/indent/reorder-alerts/check",
            post(check_reorder_alerts),
        )
        .route("/api/indent/reorder-indent", post(create_reorder_indent))
        .route("/api/indent/reorder-alerts", get(list_reorder_alerts))
        .route(
            "/api/indent/reorder-alerts/{id}/acknowledge",
            put(acknowledge_alert),
        )
}
