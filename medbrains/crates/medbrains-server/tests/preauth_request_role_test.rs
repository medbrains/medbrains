//! Callers that arrive with no hospital — a payment provider's notice, a
//! display asking to be paired — still work when requests run as
//! `medbrains_app`, which row level security applies to (migration 1206).

use crate::common;

use reqwest::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

/// Every pre-auth function from 1206 is the app's to call, and nobody else's.
#[tokio::test]
async fn the_preauth_functions_are_granted_to_the_app_only() {
    let app = common::spawn_app().await;
    let open_to_public: Vec<String> = sqlx::query_scalar(
        "SELECT p.proname::text FROM pg_proc p, aclexplode(p.proacl) a \
          WHERE p.proname = ANY($1) AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'",
    )
    .bind(FUNCTIONS)
    .fetch_all(&app.db)
    .await
    .expect("acl");
    assert!(open_to_public.is_empty(), "{open_to_public:?}");
    for name in FUNCTIONS {
        let granted: bool = sqlx::query_scalar(
            "SELECT bool_and(has_function_privilege('medbrains_app', p.oid, 'EXECUTE')) \
               FROM pg_proc p WHERE p.proname = $1",
        )
        .bind(name)
        .fetch_one(&app.db)
        .await
        .expect("privilege");
        assert!(granted, "{name}");
    }
}

const FUNCTIONS: &[&str] = &[
    "app_gateway_txn_tenant",
    "app_log_unmatched_webhook",
    "app_poll_device_pairing_request",
    "app_device_pairing_token_tenant",
    "app_register_bridge_agent",
    "app_bridge_heartbeat",
    "app_rx_verify_link",
    "app_list_public_tenant_settings",
];

/// Given a notice for an order no hospital made, When it arrives as the
/// request role, Then it is answered and filed for finance, not a 500 the
/// provider retries forever.
#[tokio::test]
async fn an_unknown_order_is_filed_not_refused() {
    let app = common::spawn_app_as_request_role().await;
    let order = format!("order_{}", Uuid::new_v4().simple());
    let resp = app
        .client
        .post(app.url("/api/webhooks/razorpay"))
        .json(&json!({ "event": "order.paid", "payload": { "order": { "entity": { "id": order } } } }))
        .send()
        .await
        .expect("webhook");
    assert_eq!(resp.status(), StatusCode::OK);
    let body: Value = resp.json().await.expect("json");
    assert_eq!(body["status"], "unknown_order");
    let filed: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM payment_webhook_exceptions \
          WHERE provider = 'razorpay' AND order_ref = $1 AND tenant_id IS NULL",
    )
    .bind(&order)
    .fetch_one(&app.db)
    .await
    .expect("exception");
    assert_eq!(filed, 1);
}

/// Given a display that names its hospital but has no credentials, When it
/// asks for a code and polls, Then it is told to wait, and each poll is counted.
#[tokio::test]
async fn a_display_asks_to_pair_and_waits() {
    let app = common::spawn_app_as_request_role().await;
    let hospital = crate::display_pairing_test::home_hospital_code(&app).await;
    let code: Value = app
        .client
        .post(app.url("/api/device-pairing/device-code"))
        .json(&json!({ "hospital_code": hospital, "app_variant": "tv" }))
        .send()
        .await
        .expect("code")
        .json()
        .await
        .expect("code json");
    let device_code = code["device_code"].as_str().expect("device code");
    for _ in 0..2 {
        let polled: Value = app
            .client
            .post(app.url("/api/device-pairing/device-token"))
            .json(&json!({ "device_code": device_code }))
            .send()
            .await
            .expect("poll")
            .json()
            .await
            .expect("poll json");
        assert_eq!(polled["status"], "pending");
    }
    let polls: i32 =
        sqlx::query_scalar("SELECT poll_count FROM device_pairing_requests WHERE device_code = $1")
            .bind(device_code)
            .fetch_one(&app.db)
            .await
            .expect("polls");
    assert_eq!(polls, 2);
}

/// Inserts a synthetic tenant and `tenant_settings` row using the owner pool for directory tests.
async fn seed_directory_tenant(
    db: &sqlx::PgPool,
    code: &str,
    name: &str,
    category: &str,
    key: &str,
    value: Value,
) {
    let tid: Uuid = sqlx::query_scalar(
        "INSERT INTO tenants (code, name, hospital_type, city, is_active) \
         VALUES ($1, $2, 'standalone_clinic', 'Chennai', true) RETURNING id",
    )
    .bind(code)
    .bind(name)
    .fetch_one(db)
    .await
    .expect("seed tenant");
    sqlx::query(
        "INSERT INTO tenant_settings (tenant_id, category, key, value) VALUES ($1, $2, $3, $4)",
    )
    .bind(tid)
    .bind(category)
    .bind(key)
    .bind(value)
    .execute(db)
    .await
    .expect("seed setting");
}

/// Seeds one published, one opted-out, and one non-allowlisted clinic; returns their `(tag, pub_name, hid_name, sec_name)`.
async fn seed_directory_fixtures(db: &sqlx::PgPool) -> (String, String, String, String) {
    let tag = Uuid::new_v4().simple().to_string()[..8].to_ascii_uppercase();
    let (pub_c, hid_c, sec_c) = (
        format!("PUB{tag}"),
        format!("HID{tag}"),
        format!("SEC{tag}"),
    );
    let (pub_n, hid_n, sec_n) = (
        format!("Marina Care {tag}"),
        format!("Private {tag}"),
        format!("Secret {tag}"),
    );
    let pub_v = json!({
        "patients": [{"name": "Hidden Patient PHI"}],
        "clinic": {"name": pub_n, "code": pub_c, "doctor": "Dr. Arul",
                   "specialty": "Dentistry", "city": "Chennai", "upiId": "secret@upi"}
    });
    let hid_v = json!({"clinic": {"name": hid_n, "code": hid_c, "publicEnabled": false}});
    let sec_v = json!({"clinic": {"name": sec_n, "code": sec_c}});
    seed_directory_tenant(db, &pub_c, &pub_n, "doctalk", "workspace", pub_v).await;
    seed_directory_tenant(db, &hid_c, &hid_n, "doctalk", "workspace", hid_v).await;
    seed_directory_tenant(db, &sec_c, &sec_n, "payments", "secrets", sec_v).await;
    (tag, pub_n, hid_n, sec_n)
}

/// Given published and opted-out clinics, When `GET /api/public/doctors` runs as `medbrains_app`,
/// Then published clinics are returned, opted-out/non-allowlisted rows are hidden, and PHI is stripped.
#[tokio::test]
async fn public_doctors_directory_reads_under_request_role_and_strips_phi() {
    let app = common::spawn_app_as_request_role().await;
    let (tag, pub_n, hid_n, sec_n) = seed_directory_fixtures(&app.db).await;

    let resp = app
        .client
        .get(app.url(&format!("/api/public/doctors?q={tag}")))
        .send()
        .await
        .expect("public doctors request");
    assert_eq!(resp.status(), StatusCode::OK);
    let body = resp.text().await.expect("response body");
    assert!(body.contains(&pub_n), "missing clinic: {body}");
    for leaked in [
        hid_n.as_str(),
        sec_n.as_str(),
        "Hidden Patient PHI",
        "secret@upi",
    ] {
        assert!(!body.contains(leaked), "unexpected leak {leaked}: {body}");
    }
    let denied = medbrains_kernel::config::list_active_tenant_settings(
        &app.state.db,
        "payments",
        "secrets",
        50,
    )
    .await
    .expect("allowlist query");
    assert!(
        denied.is_empty(),
        "non-allowlisted category leaked: {denied:?}"
    );
}
