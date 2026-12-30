//! Integration tests for #6030 (part 1): server-side mandatory MFA enrollment
//! session gate.

use crate::common;
use reqwest::StatusCode;
use serde_json::{Value, json};
use totp_rs::{Algorithm, Secret, TOTP};
use uuid::Uuid;

/// Build a TOTP generator from a base32 secret returned by `/api/auth/mfa/enroll`.
fn totp_for(secret_b32: &str) -> TOTP {
    let bytes = Secret::Encoded(secret_b32.to_owned())
        .to_bytes()
        .expect("b32");
    TOTP::new(
        Algorithm::SHA1,
        6,
        1,
        30,
        bytes,
        Some("MedBrains".to_owned()),
        "u".to_owned(),
    )
    .expect("totp")
}

/// When a tenant mandates MFA for `hospital_admin`, the server refuses clinical
/// and admin routes until the user completes `/api/auth/mfa/enroll` +
/// `/api/auth/mfa/activate`, then restores full access.
#[tokio::test]
async fn server_blocks_api_until_mandated_role_activates_mfa() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let admin = common::provision_staff(&app, &csrf, "hospital_admin", &[]).await;
    sqlx::query(
        "INSERT INTO tenant_settings (tenant_id, category, key, value) \
         VALUES ($1, 'security', 'mfa_required_roles', '[\"hospital_admin\"]'::jsonb) \
         ON CONFLICT (tenant_id, category, key) DO UPDATE SET value = EXCLUDED.value",
    )
    .bind(tenant)
    .execute(&app.db)
    .await
    .expect("mfa setting");

    let blocked = admin
        .client
        .get(app.url("/api/patients"))
        .send()
        .await
        .expect("patients");
    assert_eq!(blocked.status(), StatusCode::FORBIDDEN);
    let me = admin
        .client
        .get(app.url("/api/auth/me"))
        .send()
        .await
        .expect("me");
    assert_eq!(me.status(), StatusCode::OK);

    let enroll: Value = admin
        .client
        .post(app.url("/api/auth/mfa/enroll"))
        .header("x-csrf-token", &admin.csrf)
        .send()
        .await
        .expect("enroll")
        .json()
        .await
        .expect("enroll json");
    let code = totp_for(enroll["secret"].as_str().expect("secret"))
        .generate_current()
        .expect("code");
    let act = admin
        .client
        .post(app.url("/api/auth/mfa/activate"))
        .header("x-csrf-token", &admin.csrf)
        .json(&json!({ "code": code }))
        .send()
        .await
        .expect("activate");
    assert_eq!(act.status(), StatusCode::OK);

    let unblocked = admin
        .client
        .get(app.url("/api/patients"))
        .send()
        .await
        .expect("patients after activate");
    assert_eq!(unblocked.status(), StatusCode::OK);
}

/// `#6060` acceptance: `GET/PUT /api/auth/mfa/policy` rejects callers without
/// `admin.settings.general.manage`, reports unenrolled counts per role, forces
/// `mfa_enrollment_required` on `/api/auth/me`, and keeps the policy per-tenant.
#[tokio::test]
async fn mfa_policy_endpoint_enforces_permission_counts_and_tenant_scope() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let nurse = common::provision_staff(&app, &csrf, "nurse", &[]).await;
    let hosp_admin = common::provision_staff(&app, &csrf, "hospital_admin", &[]).await;

    let denied_get = nurse
        .client
        .get(app.url("/api/auth/mfa/policy"))
        .send()
        .await
        .expect("get");
    assert_eq!(denied_get.status(), StatusCode::FORBIDDEN);
    let denied_put = nurse
        .client
        .put(app.url("/api/auth/mfa/policy"))
        .header("x-csrf-token", &nurse.csrf)
        .json(&json!({ "required_roles": ["hospital_admin"] }))
        .send()
        .await
        .expect("put");
    assert_eq!(denied_put.status(), StatusCode::FORBIDDEN);

    let updated: Value = app
        .client
        .put(app.url("/api/auth/mfa/policy"))
        .header("x-csrf-token", &csrf)
        .json(&json!({ "required_roles": ["hospital_admin"] }))
        .send()
        .await
        .expect("admin put")
        .json()
        .await
        .expect("policy json");
    assert_eq!(updated["required_roles"], json!(["hospital_admin"]));
    let role_row = updated["roles"]
        .as_array()
        .and_then(|arr| arr.iter().find(|r| r["role"] == "hospital_admin"))
        .expect("hospital_admin row");
    assert!(role_row["unenrolled_users"].as_i64().unwrap_or(0) >= 1);

    let me: Value = hosp_admin
        .client
        .get(app.url("/api/auth/me"))
        .send()
        .await
        .expect("me")
        .json()
        .await
        .expect("me json");
    assert_eq!(me["mfa_enrollment_required"], json!(true));

    let other_tenant = Uuid::new_v4();
    assert!(
        !medbrains_mfa::mfa_required_for_role(&app.db, other_tenant, "hospital_admin")
            .await
            .expect("other tenant check")
    );
}
