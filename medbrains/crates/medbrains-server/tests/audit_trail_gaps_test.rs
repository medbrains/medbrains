//! Regression tests for #5965: audit trigger coverage across regulated tables,
//! fallback to the row's `tenant_id` when session context is unset, and no
//! silent drop of repeated edits within 5 seconds under the same `correlation_id`.

use crate::common;
use uuid::Uuid;

/// Verify all three audit-trail gap fixes:
/// 1. Regulated tables (`pharmacy_ndps_register`, `consent_records`, `blood_components`,
///    `death_records`, `mlc_cases`, `pcpndt_forms`, `restraint_documentation`, etc.)
///    have active `audit_trigger_func` triggers.
/// 2. Mutating an audited row without `app.tenant_id` set still records an `audit_log`
///    row derived from the mutated row's `tenant_id`.
/// 3. Two edits to the same record within 5 seconds under the same `app.correlation_id`
///    both produce `audit_log` rows.
#[tokio::test]
async fn audit_trigger_covers_regulated_tables_without_guc_or_five_second_drop() {
    let app = common::spawn_app().await;
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");

    // 1. Key regulated tables all carry an audit_trigger_func trigger.
    for table in [
        "pharmacy_ndps_register",
        "consent_records",
        "blood_components",
        "blood_donors",
        "death_records",
        "ipd_death_summaries",
        "mlc_cases",
        "pcpndt_forms",
        "restraint_documentation",
        "psych_seclusion_restraint",
        "nabh_bmw_disposal_log",
        "notifiable_disease_reports",
        "ipd_discharge_summaries",
        "transfusions",
    ] {
        let has_trigger: bool = sqlx::query_scalar(
            "SELECT EXISTS ( \
                 SELECT 1 FROM pg_trigger t \
                   JOIN pg_proc p ON p.oid = t.tgfoid \
                  WHERE t.tgrelid = to_regclass('public.' || $1) \
                    AND NOT t.tgisinternal \
                    AND p.proname = 'audit_trigger_func' \
             )",
        )
        .bind(table)
        .fetch_one(&app.db)
        .await
        .expect("trigger check");
        assert!(has_trigger, "{table} must have audit_trigger_func attached");
    }

    // 2. Write to newly audited `blood_donors` with NO `app.tenant_id` GUC set.
    let donor_no = format!("DNR-{}", &Uuid::new_v4().simple().to_string()[..8]);
    let mut tx_no_guc = app.db.begin().await.expect("tx no guc");
    sqlx::query("SELECT set_config('app.tenant_id', '', true)")
        .execute(&mut *tx_no_guc)
        .await
        .expect("clear tenant guc");
    let donor_id: Uuid = sqlx::query_scalar(
        "INSERT INTO blood_donors (tenant_id, donor_number, first_name, last_name, blood_group) \
         VALUES ($1, $2, 'Asha', 'Rao', 'o_positive'::blood_group) RETURNING id",
    )
    .bind(tenant)
    .bind(&donor_no)
    .fetch_one(&mut *tx_no_guc)
    .await
    .expect("insert donor without guc");
    tx_no_guc.commit().await.expect("commit no guc");

    let inserts_recorded: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM audit_log \
          WHERE tenant_id = $1 AND entity_type = 'blood_donors' \
            AND entity_id = $2 AND action = 'INSERT'",
    )
    .bind(tenant)
    .bind(donor_id)
    .fetch_one(&app.db)
    .await
    .expect("count inserts");
    assert_eq!(
        inserts_recorded, 1,
        "audit trigger must fall back to row tenant_id when app.tenant_id is unset"
    );

    // 3. Two distinct updates to the same record within 5 seconds under the same
    //    `app.correlation_id` must BOTH be recorded in `audit_log`.
    let corr = Uuid::new_v4();
    let mut tx_rapid = app.db.begin().await.expect("tx rapid");
    sqlx::query("SELECT set_config('app.tenant_id', $1, true)")
        .bind(tenant.to_string())
        .execute(&mut *tx_rapid)
        .await
        .expect("set tenant");
    sqlx::query("SELECT set_config('app.correlation_id', $1, true)")
        .bind(corr.to_string())
        .execute(&mut *tx_rapid)
        .await
        .expect("set correlation");
    sqlx::query("UPDATE blood_donors SET phone = '9000000001' WHERE id = $1")
        .bind(donor_id)
        .execute(&mut *tx_rapid)
        .await
        .expect("first update");
    sqlx::query("UPDATE blood_donors SET phone = '9000000002' WHERE id = $1")
        .bind(donor_id)
        .execute(&mut *tx_rapid)
        .await
        .expect("second update within 5s");
    tx_rapid.commit().await.expect("commit rapid");

    let updates_recorded: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM audit_log \
          WHERE tenant_id = $1 AND entity_type = 'blood_donors' \
            AND entity_id = $2 AND action = 'UPDATE' AND correlation_id = $3",
    )
    .bind(tenant)
    .bind(donor_id)
    .bind(corr)
    .fetch_one(&app.db)
    .await
    .expect("count rapid updates");
    assert_eq!(
        updates_recorded, 2,
        "second edit within 5 seconds under the same correlation_id must not be dropped"
    );
}
