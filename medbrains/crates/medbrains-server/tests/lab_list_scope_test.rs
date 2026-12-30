//! Regression tests for #5253 (item 2): `list_home_collections` and
//! `list_critical_alerts` enforce per-patient ReBAC filtering rather than
//! returning every row in the tenant.

use crate::common;
use reqwest::StatusCode;
use serde_json::Value;
use uuid::Uuid;

/// Seed a patient, encounter, lab order, result, critical alert, and home collection.
async fn seed_lab_records(
    app: &common::TestApp,
    tenant: Uuid,
    dept: Uuid,
    ordered_by: Uuid,
    test_id: Uuid,
    tag: &str,
) -> (Uuid, Uuid, Uuid) {
    let patient: Uuid = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
         VALUES ($1, $2, 'Lab', 'Patient', 'female', '9000000001') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("LS-{tag}"))
    .fetch_one(&app.db)
    .await
    .expect("patient");
    let encounter: Uuid = sqlx::query_scalar(
        "INSERT INTO encounters (tenant_id, patient_id, encounter_type, department_id, doctor_id) \
         VALUES ($1, $2, 'opd', $3, $4) RETURNING id",
    )
    .bind(tenant)
    .bind(patient)
    .bind(dept)
    .bind(ordered_by)
    .fetch_one(&app.db)
    .await
    .expect("encounter");
    let order: Uuid = sqlx::query_scalar(
        "INSERT INTO lab_orders (tenant_id, encounter_id, patient_id, test_id, ordered_by, department_id) \
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(tenant)
    .bind(encounter)
    .bind(patient)
    .bind(test_id)
    .bind(ordered_by)
    .bind(dept)
    .fetch_one(&app.db)
    .await
    .expect("order");
    let result: Uuid = sqlx::query_scalar(
        "INSERT INTO lab_results (tenant_id, order_id, parameter_name, value, unit, entered_by) \
         VALUES ($1, $2, 'K+', '6.8', 'mEq/L', $3) RETURNING id",
    )
    .bind(tenant)
    .bind(order)
    .bind(ordered_by)
    .fetch_one(&app.db)
    .await
    .expect("result");
    let alert: Uuid = sqlx::query_scalar(
        "INSERT INTO lab_critical_alerts (tenant_id, order_id, result_id, patient_id, \
            parameter_name, value, flag) \
         VALUES ($1, $2, $3, $4, 'K+', '6.8', 'critical_high'::lab_result_flag) RETURNING id",
    )
    .bind(tenant)
    .bind(order)
    .bind(result)
    .bind(patient)
    .fetch_one(&app.db)
    .await
    .expect("alert");
    let hc: Uuid = sqlx::query_scalar(
        "INSERT INTO lab_home_collections (tenant_id, order_id, patient_id, scheduled_date, address_line) \
         VALUES ($1, $2, $3, CURRENT_DATE, $4) RETURNING id",
    )
    .bind(tenant)
    .bind(order)
    .bind(patient)
    .bind(format!("123 Secret St {tag}"))
    .fetch_one(&app.db)
    .await
    .expect("home collection");
    (patient, alert, hc)
}

/// A non-bypass staff user holding `lab.orders.list` and `lab.samples.list` sees
/// only the critical alerts and home collections for patients they are granted
/// access to — never another patient's rows.
#[tokio::test]
async fn home_collections_and_critical_alerts_filter_by_patient_access() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin_id): (Uuid, Uuid) =
        sqlx::query_as("SELECT tenant_id, id FROM users WHERE username = 'admin'")
            .fetch_one(&app.db)
            .await
            .expect("admin");
    let dept: Uuid = sqlx::query_scalar("SELECT id FROM departments WHERE tenant_id = $1 LIMIT 1")
        .bind(tenant)
        .fetch_one(&app.db)
        .await
        .expect("dept");
    let test_id: Uuid = sqlx::query_scalar(
        "INSERT INTO lab_test_catalog (tenant_id, code, name) VALUES ($1, $2, 'Potassium') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("K-{}", &Uuid::new_v4().simple().to_string()[..6]))
    .fetch_one(&app.db)
    .await
    .expect("test");

    let (p_allowed, alert_allowed, hc_allowed) =
        seed_lab_records(&app, tenant, dept, admin_id, test_id, "ALLOW").await;
    let (_p_hidden, alert_hidden, hc_hidden) =
        seed_lab_records(&app, tenant, dept, admin_id, test_id, "HIDE").await;

    let tech = common::provision_staff_with(
        &app,
        &csrf,
        "lab_technician",
        &["lab.orders.list", "lab.samples.list"],
        &[],
    )
    .await;
    sqlx::query(
        "INSERT INTO relation_tuples (tenant_id, object_type, object_id, relation, \
            subject_type, subject_id, granted_by) \
         VALUES ($1, 'patient', $2, 'viewer', 'user', $3::text, $4)",
    )
    .bind(tenant)
    .bind(p_allowed)
    .bind(tech.user_id)
    .bind(admin_id)
    .execute(&app.db)
    .await
    .expect("grant patient");

    let hc_resp = tech
        .client
        .get(app.url("/api/lab/home-collections"))
        .send()
        .await
        .expect("get hc");
    assert_eq!(hc_resp.status(), StatusCode::OK);
    let hcs: Vec<Value> = hc_resp.json().await.expect("hc json");
    let hc_ids: Vec<&str> = hcs.iter().filter_map(|v| v["id"].as_str()).collect();
    assert!(hc_ids.contains(&hc_allowed.to_string().as_str()));
    assert!(!hc_ids.contains(&hc_hidden.to_string().as_str()));

    let al_resp = tech
        .client
        .get(app.url("/api/lab/critical-alerts"))
        .send()
        .await
        .expect("get alerts");
    assert_eq!(al_resp.status(), StatusCode::OK);
    let alerts: Vec<Value> = al_resp.json().await.expect("alerts json");
    let al_ids: Vec<&str> = alerts.iter().filter_map(|v| v["id"].as_str()).collect();
    assert!(al_ids.contains(&alert_allowed.to_string().as_str()));
    assert!(!al_ids.contains(&alert_hidden.to_string().as_str()));
}
