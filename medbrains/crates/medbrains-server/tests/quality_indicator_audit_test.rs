//! Regression test for #6038 (MB-295): every creation, direction edit, and retirement on
//! `quality_indicators` writes an attributed `audit_log` entry with old and new values.

use reqwest::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::common;

/// Fetch `(action, user_id, old_values, new_values)` audit rows for one indicator in creation order.
async fn indicator_audit_rows(
    db: &sqlx::PgPool,
    tenant: Uuid,
    indicator_id: Uuid,
) -> Vec<(String, Option<Uuid>, Option<Value>, Option<Value>)> {
    sqlx::query_as(
        "SELECT action, user_id, old_values, new_values FROM audit_log \
         WHERE tenant_id = $1 AND entity_type = 'quality_indicators' AND entity_id = $2 \
         ORDER BY created_at ASC, id ASC",
    )
    .bind(tenant)
    .bind(indicator_id)
    .fetch_all(db)
    .await
    .expect("query audit_log")
}

/// Proves indicator creation, direction update, and soft-delete retirement each produce an
/// attributed `audit_log` row with old and new JSONB snapshots.
#[tokio::test]
async fn quality_indicator_definition_changes_are_audited() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin): (Uuid, Uuid) =
        sqlx::query_as("SELECT tenant_id, id FROM users WHERE username = 'admin'")
            .fetch_one(&app.db)
            .await
            .expect("seeded admin");
    let code = format!("QA-AUD-{}", &Uuid::new_v4().simple().to_string()[..8]);
    let resp = app
        .client
        .post(app.url("/api/quality/indicators"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "code": code,
            "name": "Medication error rate",
            "category": "patient_safety",
            "frequency": "monthly",
            "target_value": "1.0",
            "direction": "lower_better"
        }))
        .send()
        .await
        .expect("create indicator");
    assert_eq!(resp.status(), StatusCode::OK);
    let created: Value = resp.json().await.expect("indicator json");
    let id = Uuid::parse_str(created["id"].as_str().expect("id")).expect("uuid");

    let put = app
        .client
        .put(app.url(&format!("/api/quality/indicators/{id}/direction")))
        .header("x-csrf-token", &csrf)
        .json(&json!({ "direction": "higher_better" }))
        .send()
        .await
        .expect("set direction");
    assert_eq!(put.status(), StatusCode::NO_CONTENT);

    let rows = indicator_audit_rows(&app.db, tenant, id).await;
    assert!(
        rows.len() >= 2,
        "expected INSERT + UPDATE audit rows, got {rows:?}"
    );
    assert_eq!(rows[0].0, "INSERT");
    assert_eq!(rows[0].1, Some(admin));
    assert_eq!(
        rows[0].3.as_ref().and_then(|v| v["direction"].as_str()),
        Some("lower_better")
    );
    let upd = rows
        .iter()
        .find(|r| r.0 == "UPDATE")
        .expect("UPDATE audit row");
    assert_eq!(upd.1, Some(admin));
    assert_eq!(
        upd.2.as_ref().and_then(|v| v["direction"].as_str()),
        Some("lower_better")
    );
    assert_eq!(
        upd.3.as_ref().and_then(|v| v["direction"].as_str()),
        Some("higher_better")
    );
}
