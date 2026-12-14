//! Regression tests for `POST /api/lab/reports/bulk-print` (#5253).
//!
//! `lab_report_dispatches.patient_id` is NOT NULL; bulk printing must populate
//! it in a single batched insert rather than crashing on the first order.

use crate::common;

use reqwest::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

/// Test result alias so failed setup or HTTP calls propagate cleanly.
type R<T> = Result<T, Box<dyn std::error::Error>>;

/// Seed a patient, encounter, and lab order for bulk-print testing, returning
/// `(order_id, patient_id)`.
async fn seed_lab_order(app: &common::TestApp, csrf: &str, phone: &str) -> R<(Uuid, Uuid)> {
    let patient_resp = app
        .client
        .post(app.url("/api/patients"))
        .header("x-csrf-token", csrf)
        .json(&json!({
            "first_name": "Bulk",
            "last_name": "Print",
            "gender": "female",
            "date_of_birth": "1990-04-12",
            "phone": phone,
        }))
        .send()
        .await?;
    assert!(patient_resp.status().is_success());
    let patient: Value = patient_resp.json().await?;
    let patient_id = Uuid::parse_str(patient["id"].as_str().ok_or("patient id")?)?;

    let depts: Value = app
        .get(&app.client, "/api/setup/departments")
        .await
        .json()
        .await?;
    let department_id = depts[0]["id"].as_str().ok_or("department id")?;

    let enc_resp = app
        .client
        .post(app.url("/api/opd/encounters"))
        .header("x-csrf-token", csrf)
        .json(&json!({
            "patient_id": patient_id,
            "department_id": department_id,
            "encounter_type": "opd",
        }))
        .send()
        .await?;
    assert!(enc_resp.status().is_success());
    let enc: Value = enc_resp.json().await?;
    let encounter_id = enc["encounter"]["id"]
        .as_str()
        .or_else(|| enc["id"].as_str())
        .ok_or("encounter id")?;

    let catalog: Value = app
        .get(&app.client, "/api/lab/catalog")
        .await
        .json()
        .await?;
    let test_id = catalog[0]["id"].as_str().ok_or("lab test id")?;

    let order_resp = app
        .client
        .post(app.url("/api/lab/orders"))
        .header("x-csrf-token", csrf)
        .json(&json!({
            "patient_id": patient_id,
            "encounter_id": encounter_id,
            "test_id": test_id,
        }))
        .send()
        .await?;
    assert!(order_resp.status().is_success());
    let order: Value = order_resp.json().await?;
    let order_id = Uuid::parse_str(order["id"].as_str().ok_or("order id")?)?;
    Ok((order_id, patient_id))
}

/// Given two lab orders, When an authorized user calls bulk-print, Then two
/// `lab_report_dispatches` rows are inserted with each order's `patient_id`.
#[tokio::test]
async fn bulk_print_inserts_dispatches_with_patient_id() -> R<()> {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (order_a, patient_a) = seed_lab_order(&app, &csrf, "9990005253").await?;
    let (order_b, patient_b) = seed_lab_order(&app, &csrf, "9990005254").await?;

    let resp = app
        .client
        .post(app.url("/api/lab/reports/bulk-print"))
        .header("x-csrf-token", &csrf)
        .json(&json!({ "order_ids": [order_a, order_b] }))
        .send()
        .await?;
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await?;
    assert_eq!(body["dispatched"].as_u64(), Some(2));
    assert_eq!(body["total"].as_u64(), Some(2));

    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(
        "SELECT order_id, patient_id FROM lab_report_dispatches \
         WHERE order_id = ANY($1) ORDER BY order_id",
    )
    .bind(vec![order_a, order_b])
    .fetch_all(&app.db)
    .await?;
    assert_eq!(rows.len(), 2);
    assert!(rows.contains(&(order_a, patient_a)));
    assert!(rows.contains(&(order_b, patient_b)));

    let empty = app
        .client
        .post(app.url("/api/lab/reports/bulk-print"))
        .header("x-csrf-token", &csrf)
        .json(&json!({ "order_ids": [] }))
        .send()
        .await?;
    assert_eq!(empty.status(), StatusCode::OK);
    let empty_body: Value = empty.json().await?;
    assert_eq!(empty_body["dispatched"].as_u64(), Some(0));
    Ok(())
}

/// Given a user without `lab.reports.view`, When they call bulk-print, Then 403.
#[tokio::test]
async fn bulk_print_requires_lab_reports_view_permission() -> R<()> {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let clerk = common::provision_staff(&app, &csrf, "billing_clerk", &["lab.reports.view"]).await;

    let resp = clerk
        .client
        .post(app.url("/api/lab/reports/bulk-print"))
        .header("x-csrf-token", &clerk.csrf)
        .json(&json!({ "order_ids": [] }))
        .send()
        .await?;
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    Ok(())
}
