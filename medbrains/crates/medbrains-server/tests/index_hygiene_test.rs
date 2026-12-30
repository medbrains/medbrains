//! Integration tests for #5971 Phase 1: `audit_log(tenant_id, correlation_id)`
//! index presence across partitions and removal of exact duplicate indexes.

use crate::common;

/// Verifies `idx_audit_log_tenant_correlation` exists on `public.audit_log` and
/// the 7 exact duplicate non-unique indexes have been dropped while their backing
/// unique constraints remain intact.
#[tokio::test]
async fn audit_correlation_index_present_and_exact_duplicates_dropped() {
    let app = common::spawn_app().await;

    let corr_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pg_indexes \
         WHERE schemaname = 'public' AND tablename = 'audit_log' \
           AND indexname = 'idx_audit_log_tenant_correlation')",
    )
    .fetch_one(&app.db)
    .await
    .expect("check audit_log correlation index");
    assert!(
        corr_exists,
        "idx_audit_log_tenant_correlation must exist on public.audit_log"
    );

    let dropped = [
        "idx_refresh_tokens_hash",
        "idx_attendance_records_employee",
        "idx_duty_rosters_employee",
        "idx_ipd_discharge_summaries_admission",
        "idx_ipd_discharge_workflows_admission",
        "idx_ipd_discharge_tat_admission",
        "idx_ot_preop_handoff_booking",
    ];
    let remaining: Vec<String> = sqlx::query_scalar(
        "SELECT indexname FROM pg_indexes \
         WHERE schemaname = 'public' AND indexname = ANY($1)",
    )
    .bind(&dropped[..])
    .fetch_all(&app.db)
    .await
    .expect("check dropped duplicate indexes");
    assert!(
        remaining.is_empty(),
        "expected dropped duplicate indexes to be absent, found: {remaining:?}"
    );

    let kept_unique = [
        "refresh_tokens_token_hash_key",
        "attendance_records_tenant_id_employee_id_attendance_date_key",
        "duty_rosters_tenant_id_employee_id_roster_date_key",
        "ipd_discharge_summaries_admission_id_key",
        "ipd_discharge_workflows_admission_id_key",
        "ipd_discharge_tat_log_admission_id_key",
        "ot_preop_handoffs_booking_uniq",
    ];
    let kept_count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM pg_indexes \
         WHERE schemaname = 'public' AND indexname = ANY($1)",
    )
    .bind(&kept_unique[..])
    .fetch_one(&app.db)
    .await
    .expect("check backing unique indexes");
    assert_eq!(kept_count, 7, "all 7 backing unique indexes must remain");
}
