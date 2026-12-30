//! Integration tests for #6030 (part 2): sealed TOTP secrets at rest and
//! second-factor enforcement on privileged password resets.

use crate::common;
use reqwest::StatusCode;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use totp_rs::{Algorithm, Secret, TOTP};
use uuid::Uuid;

/// Hash an SMS reset OTP the same way `medbrains-auth` stores `password_reset_otps.otp_hash`.
fn hash_otp(otp: &str) -> String {
    let mut h = Sha256::new();
    h.update(otp.as_bytes());
    hex::encode(h.finalize())
}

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

/// Enrolled TOTP secrets are AEAD-sealed at rest (`sealed:v1:`), and privileged
/// password resets refuse SMS-only confirmation while succeeding with a valid
/// second factor.
#[tokio::test]
async fn totp_secrets_are_sealed_at_rest_and_privileged_reset_requires_second_factor() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let admin = common::provision_staff(&app, &csrf, "hospital_admin", &[]).await;
    let username: String = sqlx::query_scalar("SELECT username FROM users WHERE id = $1")
        .bind(admin.user_id)
        .fetch_one(&app.db)
        .await
        .expect("user");
    sqlx::query(
        "INSERT INTO password_reset_otps (tenant_id, user_id, otp_hash, expires_at) \
         VALUES ($1, $2, $3, now() + interval '10 minutes')",
    )
    .bind(tenant)
    .bind(admin.user_id)
    .bind(hash_otp("123456"))
    .execute(&app.db)
    .await
    .expect("otp");

    let anon = reqwest::Client::new();
    let confirm = |body: Value| {
        anon.post(app.url("/api/auth/password-reset/confirm"))
            .json(&body)
            .send()
    };
    let sms_only = confirm(json!({
        "username": username,
        "otp": "123456",
        "new_password": "StrongerPassword#99"
    }))
    .await
    .expect("sms only");
    assert_eq!(sms_only.status(), StatusCode::FORBIDDEN);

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
    let raw = enroll["secret"].as_str().expect("secret");
    let stored: String = sqlx::query_scalar("SELECT mfa_secret FROM users WHERE id = $1")
        .bind(admin.user_id)
        .fetch_one(&app.db)
        .await
        .expect("stored");
    assert!(stored.starts_with("sealed:v1:") && !stored.contains(raw));

    let code = totp_for(raw).generate_current().expect("code");
    let act: Value = admin
        .client
        .post(app.url("/api/auth/mfa/activate"))
        .header("x-csrf-token", &admin.csrf)
        .json(&json!({ "code": code }))
        .send()
        .await
        .expect("activate")
        .json()
        .await
        .expect("act json");
    let recovery = act["recovery_codes"][0].as_str().expect("rc");

    let no_mfa = confirm(json!({
        "username": username,
        "otp": "123456",
        "new_password": "StrongerPassword#99"
    }))
    .await
    .expect("no mfa");
    assert_eq!(no_mfa.status(), StatusCode::FORBIDDEN);

    let with_mfa = confirm(json!({
        "username": username,
        "otp": "123456",
        "new_password": "StrongerPassword#99",
        "mfa_code": recovery
    }))
    .await
    .expect("with mfa");
    assert_eq!(with_mfa.status(), StatusCode::OK);
}
