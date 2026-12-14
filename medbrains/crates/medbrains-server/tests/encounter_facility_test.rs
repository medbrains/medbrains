//! Integration tests for MB-205 PR 4a: `encounters.facility_id` defaulting & assignment scope.

use crate::common;
use reqwest::StatusCode;
use uuid::Uuid;

/// Inserts a clinical facility for the test tenant and returns its id.
async fn insert_facility(db: &sqlx::PgPool, tenant_id: Uuid, code: &str, name: &str) -> Uuid {
    sqlx::query_scalar(
        "INSERT INTO facilities (tenant_id, code, name, facility_type, status, is_active) \
         VALUES ($1, $2, $3, 'main_hospital', 'active', true) RETURNING id",
    )
    .bind(tenant_id)
    .bind(code)
    .bind(name)
    .fetch_one(db)
    .await
    .expect("insert facility")
}

/// Inserts a patient for the test tenant and returns its id.
async fn insert_patient(db: &sqlx::PgPool, tenant_id: Uuid, uhid: &str) -> Uuid {
    sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
         VALUES ($1, $2, 'Fac', 'Patient', 'female', '9000000004') RETURNING id",
    )
    .bind(tenant_id)
    .bind(uhid)
    .fetch_one(db)
    .await
    .expect("insert patient")
}

/// Sends `POST /api/opd/encounters` with an optional `facility_id` and returns the response.
async fn post_visit(
    client: &reqwest::Client,
    url: String,
    csrf: &str,
    patient_id: Uuid,
    department_id: Uuid,
    facility_id: Option<Uuid>,
) -> reqwest::Response {
    let mut body = serde_json::json!({ "patient_id": patient_id, "department_id": department_id });
    if let Some(fid) = facility_id {
        body["facility_id"] = serde_json::json!(fid);
    }
    client
        .post(url)
        .header("X-CSRF-Token", csrf)
        .json(&body)
        .send()
        .await
        .expect("post encounter")
}

/// Verifies single-facility default, multi-facility NULL/explicit pick, and 404 assignment guard.
#[tokio::test]
async fn encounter_facility_resolution_and_assignment_scope() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let tid: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let dept: Uuid = sqlx::query_scalar("SELECT id FROM departments WHERE tenant_id = $1 LIMIT 1")
        .bind(tid)
        .fetch_one(&app.db)
        .await
        .expect("department");
    sqlx::query("UPDATE facilities SET is_active = false WHERE tenant_id = $1")
        .bind(tid)
        .execute(&app.db)
        .await
        .expect("deactivate seed facilities");

    let tag = Uuid::new_v4().simple().to_string()[..6].to_uppercase();
    let fac_a = insert_facility(&app.db, tid, &format!("FA{tag}"), "Wing A").await;
    let p1 = insert_patient(&app.db, tid, &format!("FAC1{tag}")).await;
    let r1 = post_visit(
        &app.client,
        app.url("/api/opd/encounters"),
        &csrf,
        p1,
        dept,
        None,
    )
    .await;
    assert_eq!(r1.status(), StatusCode::OK);
    let b1: serde_json::Value = r1.json().await.expect("j1");
    assert_eq!(b1["encounter"]["facility_id"], fac_a.to_string());
    assert_eq!(b1["encounter"]["facility_source"], "recorded");

    let fac_b = insert_facility(&app.db, tid, &format!("FB{tag}"), "Wing B").await;
    let p2 = insert_patient(&app.db, tid, &format!("FAC2{tag}")).await;
    let r2 = post_visit(
        &app.client,
        app.url("/api/opd/encounters"),
        &csrf,
        p2,
        dept,
        None,
    )
    .await;
    assert_eq!(r2.status(), StatusCode::OK);
    assert!(
        r2.json::<serde_json::Value>().await.expect("j2")["encounter"]["facility_id"].is_null()
    );

    let p3 = insert_patient(&app.db, tid, &format!("FAC3{tag}")).await;
    let r3 = post_visit(
        &app.client,
        app.url("/api/opd/encounters"),
        &csrf,
        p3,
        dept,
        Some(fac_b),
    )
    .await;
    assert_eq!(r3.status(), StatusCode::OK);
    assert_eq!(
        r3.json::<serde_json::Value>().await.expect("j3")["encounter"]["facility_id"],
        fac_b.to_string()
    );

    let desk = common::provision_staff(&app, &csrf, "receptionist", &[]).await;
    sqlx::query("INSERT INTO user_facility_assignments (tenant_id, user_id, facility_id, is_primary) VALUES ($1, $2, $3, true)")
        .bind(tid).bind(desk.user_id).bind(fac_a).execute(&app.db).await.expect("assign desk");
    let p4 = insert_patient(&app.db, tid, &format!("FAC4{tag}")).await;
    let r4 = post_visit(
        &desk.client,
        app.url("/api/opd/encounters"),
        &desk.csrf,
        p4,
        dept,
        Some(fac_b),
    )
    .await;
    assert_eq!(r4.status(), StatusCode::NOT_FOUND);
}
