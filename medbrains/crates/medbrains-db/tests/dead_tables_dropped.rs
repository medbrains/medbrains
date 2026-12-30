//! Verify migration 1548 removes the 52 verified-dead tables (#5970) while
//! keeping live sibling tables intact.
//!
//!   `make test-db`, then `cargo test -p medbrains-db --test dead_tables_dropped`.

#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)]

use medbrains_db_migrations::testing::fresh_db;

const DROPPED_TABLES: &[&str] = &[
    "age_estimations",
    "approval_delegations",
    "calibration_agencies",
    "camp_referral_plans",
    "claim_procedures",
    "comm_escalation_rules",
    "cylinder_storage_summary",
    "death_other_conditions",
    "drug_catalog",
    "education_materials",
    "gas_incidents",
    "histopath_results",
    "insurance_companies",
    "inventory_catalog",
    "lab_critical_value_metrics",
    "lab_performance_metrics",
    "lab_pt_results",
    "lab_qc_metrics",
    "lab_tat_metrics",
    "leave_applications",
    "leave_types",
    "master_config",
    "mlc_samples",
    "module_sidecars",
    "multi_doctor_appointments",
    "nabl_scope_of_accreditation",
    "package_additional_charges",
    "package_bills",
    "package_exclusions",
    "package_exclusions_used",
    "patient_education",
    "pcpndt_equipment",
    "pcpndt_form_f_compliance",
    "pcpndt_inspections",
    "pcpndt_procedure_summary",
    "pcpndt_qualified_personnel",
    "peso_inspections",
    "prescription_medications",
    "quality_document_versions",
    "quality_indicator_data",
    "rca_actions",
    "rca_data_sources",
    "rca_reports",
    "rca_root_causes",
    "rca_team_members",
    "stock_transfer_items",
    "stock_transfers",
    "tat_alerts",
    "tds_certificates",
    "tpa_companies",
    "training_attendance",
    "trainings",
];

const LIVE_SIBLINGS: &[&str] = &[
    "patient_insurances",
    "ipd_discharge_tat_log",
    "ipd_intake_output",
    "intake_output",
];

/// Given a freshly migrated database, none of the 52 dead tables remain while
/// live sibling tables stay present.
#[tokio::test]
async fn dead_tables_are_removed_and_live_siblings_remain() {
    let db = fresh_db().await.expect("test database");
    let owner = db.owner().await.expect("owner pool");

    let dropped: Vec<String> = DROPPED_TABLES.iter().map(|s| (*s).to_owned()).collect();
    let still_present: Vec<String> = sqlx::query_scalar(
        "SELECT tablename FROM pg_tables \
         WHERE schemaname = 'public' AND tablename = ANY($1)",
    )
    .bind(&dropped)
    .fetch_all(&owner)
    .await
    .expect("query pg_tables for dropped");
    assert!(
        still_present.is_empty(),
        "dead tables should be dropped: {still_present:?}"
    );

    let siblings: Vec<String> = LIVE_SIBLINGS.iter().map(|s| (*s).to_owned()).collect();
    let present_siblings: Vec<String> = sqlx::query_scalar(
        "SELECT tablename FROM pg_tables \
         WHERE schemaname = 'public' AND tablename = ANY($1)",
    )
    .bind(&siblings)
    .fetch_all(&owner)
    .await
    .expect("query pg_tables for live siblings");
    assert_eq!(
        present_siblings.len(),
        LIVE_SIBLINGS.len(),
        "live sibling tables must remain: got {present_siblings:?}"
    );
}
