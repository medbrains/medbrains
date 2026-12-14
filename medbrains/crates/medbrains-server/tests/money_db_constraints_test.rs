//! Regression tests for #5969: PostgreSQL CHECK constraints enforce
//! non-negative amounts, positive payment/refund amounts, and currency scale
//! on core billing and pharmacy sales tables.

use crate::common;
use uuid::Uuid;

/// Verify negative money values and invalid scale are rejected with `23514`
/// across `invoices`, `payments`, `refunds`, and `insurance_claims`.
#[tokio::test]
async fn db_rejects_negative_and_sub_paise_money_values() {
    let app = common::spawn_app().await;
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let tag = &Uuid::new_v4().simple().to_string()[..8];
    let patient: Uuid = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
         VALUES ($1, $2, 'Money', 'Guard', 'male', '9000000002') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("MNY{tag}"))
    .fetch_one(&app.db)
    .await
    .expect("patient");

    let bad_inv = sqlx::query(
        "INSERT INTO invoices (tenant_id, patient_id, invoice_number, total_amount) \
         VALUES ($1, $2, $3, -10.00)",
    )
    .bind(tenant)
    .bind(patient)
    .bind(format!("INV-NEG-{tag}"))
    .execute(&app.db)
    .await
    .expect_err("negative invoice total must fail");
    assert_eq!(
        bad_inv
            .as_database_error()
            .and_then(|d| d.code())
            .as_deref(),
        Some("23514")
    );

    let inv_id: Uuid = sqlx::query_scalar(
        "INSERT INTO invoices (tenant_id, patient_id, invoice_number, total_amount) \
         VALUES ($1, $2, $3, 500.00) RETURNING id",
    )
    .bind(tenant)
    .bind(patient)
    .bind(format!("INV-OK-{tag}"))
    .fetch_one(&app.db)
    .await
    .expect("valid invoice");

    let bad_pay = sqlx::query(
        "INSERT INTO payments (tenant_id, invoice_id, amount, mode) VALUES ($1, $2, 0, 'cash')",
    )
    .bind(tenant)
    .bind(inv_id)
    .execute(&app.db)
    .await
    .expect_err("zero payment must fail");
    assert_eq!(
        bad_pay
            .as_database_error()
            .and_then(|d| d.code())
            .as_deref(),
        Some("23514")
    );

    let bad_ref = sqlx::query(
        "INSERT INTO refunds (tenant_id, invoice_id, refund_number, amount, reason, mode) \
         VALUES ($1, $2, $3, -5.00, 'err', 'cash')",
    )
    .bind(tenant)
    .bind(inv_id)
    .bind(format!("REF-NEG-{tag}"))
    .execute(&app.db)
    .await
    .expect_err("negative refund must fail");
    assert_eq!(
        bad_ref
            .as_database_error()
            .and_then(|d| d.code())
            .as_deref(),
        Some("23514")
    );

    let bad_scale = sqlx::query(
        "INSERT INTO insurance_claims \
         (tenant_id, invoice_id, patient_id, insurance_provider, claim_number, total_bill_amount) \
         VALUES ($1, $2, $3, 'TestInsurer', $4, 100.005)",
    )
    .bind(tenant)
    .bind(inv_id)
    .bind(patient)
    .bind(format!("CLM-SCL-{tag}"))
    .execute(&app.db)
    .await
    .expect_err("3-decimal claim bill amount must fail");
    assert_eq!(
        bad_scale
            .as_database_error()
            .and_then(|d| d.code())
            .as_deref(),
        Some("23514")
    );
}
