//! Integration tests for migrations 1546/1547: typed `approved_amount` column
//! and non-negative money constraints on `payment_gateway_transactions` (#5969).

use crate::common;
use rust_decimal::Decimal;
use uuid::Uuid;

/// Asserts that a SQL execution fails with PostgreSQL `check_violation` (`23514`).
fn assert_check_violation(res: Result<sqlx::postgres::PgQueryResult, sqlx::Error>, label: &str) {
    let err = res.expect_err(&format!("{label}: expected check_violation"));
    let code = err
        .as_database_error()
        .and_then(|e| e.code().map(|c| c.into_owned()));
    assert_eq!(code.as_deref(), Some("23514"), "{label}: got {err:?}");
}

/// Verifies `payment_gateway_transactions.approved_amount` is a real numeric(12,2)
/// column that enforces non-negative money rules while accepting valid amounts.
#[tokio::test]
async fn payment_gateway_approved_amount_column_and_money_checks() {
    let app = common::spawn_app().await;
    let tid: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let mut conn = medbrains_db::pool::tenant_conn(&app.db, &tid)
        .await
        .expect("tenant conn");

    // Negative approved_amount must fail with check_violation (23514).
    assert_check_violation(
        sqlx::query(
            "INSERT INTO payment_gateway_transactions \
             (tenant_id, gateway_order_id, amount, approved_amount, status) \
             VALUES ($1, $2, 100.00, -5.00, 'captured')",
        )
        .bind(tid)
        .bind(format!("ord-neg-app-{}", Uuid::new_v4().simple()))
        .execute(&mut *conn)
        .await,
        "negative approved_amount",
    );

    // Negative amount must fail with check_violation (23514).
    assert_check_violation(
        sqlx::query(
            "INSERT INTO payment_gateway_transactions \
             (tenant_id, gateway_order_id, amount, status) \
             VALUES ($1, $2, -10.00, 'created')",
        )
        .bind(tid)
        .bind(format!("ord-neg-amt-{}", Uuid::new_v4().simple()))
        .execute(&mut *conn)
        .await,
        "negative amount",
    );

    // Negative refund_amount must fail with check_violation (23514).
    assert_check_violation(
        sqlx::query(
            "INSERT INTO payment_gateway_transactions \
             (tenant_id, gateway_order_id, amount, refund_amount, status) \
             VALUES ($1, $2, 100.00, -1.00, 'refunded')",
        )
        .bind(tid)
        .bind(format!("ord-neg-ref-{}", Uuid::new_v4().simple()))
        .execute(&mut *conn)
        .await,
        "negative refund_amount",
    );

    // Valid partial approval persists cleanly in the typed column.
    let saved: Option<Decimal> = sqlx::query_scalar(
        "INSERT INTO payment_gateway_transactions \
         (tenant_id, gateway_order_id, amount, approved_amount, status) \
         VALUES ($1, $2, 250.00, 175.50, 'captured') \
         RETURNING approved_amount",
    )
    .bind(tid)
    .bind(format!("ord-ok-{}", Uuid::new_v4().simple()))
    .fetch_one(&mut *conn)
    .await
    .expect("valid approved_amount insert");
    assert_eq!(saved, Some(Decimal::new(17550, 2)));
}
