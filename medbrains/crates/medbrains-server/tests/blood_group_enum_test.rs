//! Regression tests for #5963: `transfusions.blood_group`,
//! `blood_requests.patient_blood_group`, and `blood_requests.blood_group`
//! use the canonical `public.blood_group` enum.

use crate::common;
use uuid::Uuid;

/// Verify all three columns use the `blood_group` PostgreSQL enum and reject
/// invalid text values with SQLSTATE `22P02` while accepting valid enum values.
#[tokio::test]
async fn transfusions_and_blood_requests_enforce_blood_group_enum() {
    let app = common::spawn_app().await;
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");

    for (table, col) in [
        ("transfusions", "blood_group"),
        ("blood_requests", "patient_blood_group"),
        ("blood_requests", "blood_group"),
    ] {
        let udt: String = sqlx::query_scalar(
            "SELECT udt_name FROM information_schema.columns \
              WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2",
        )
        .bind(table)
        .bind(col)
        .fetch_one(&app.db)
        .await
        .expect("column metadata");
        assert_eq!(
            udt, "blood_group",
            "{table}.{col} must use blood_group enum"
        );
    }

    let bad_t = sqlx::query(
        "INSERT INTO transfusions (tenant_id, bag_number, blood_group) VALUES ($1, 'BAD-1', 'Z++')",
    )
    .bind(tenant)
    .execute(&app.db)
    .await
    .expect_err("invalid transfusions.blood_group must fail");
    let code_t = bad_t
        .as_database_error()
        .and_then(|d| d.code().map(|c| c.into_owned()));
    assert_eq!(code_t.as_deref(), Some("22P02"));

    let bad_r = sqlx::query(
        "INSERT INTO blood_requests (tenant_id, patient_blood_group, blood_group) \
         VALUES ($1, 'not_a_group', 'o_positive')",
    )
    .bind(tenant)
    .execute(&app.db)
    .await
    .expect_err("invalid blood_requests.patient_blood_group must fail");
    let code_r = bad_r
        .as_database_error()
        .and_then(|d| d.code().map(|c| c.into_owned()));
    assert_eq!(code_r.as_deref(), Some("22P02"));

    sqlx::query(
        "INSERT INTO blood_requests (tenant_id, patient_blood_group, blood_group) \
         VALUES ($1, 'a_positive'::blood_group, 'o_negative'::blood_group)",
    )
    .bind(tenant)
    .execute(&app.db)
    .await
    .expect("valid enum values must succeed");
}
