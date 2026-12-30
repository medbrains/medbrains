//! Integration tests for digital signature endpoints + signing module.
//! Per RFCs/sprints/SPRINT-doctor-activities.md §7.

use crate::common;

use reqwest::StatusCode;
use serde_json::json;

use medbrains_server::signing;

// ──────────────────────────────────────────────────────────
//  Pure unit tests on the signing module (no HTTP server)
// ──────────────────────────────────────────────────────────

#[test]
fn test_canonicalization_is_deterministic() {
    let a = json!({ "z": 1, "a": 2, "m": { "y": 3, "x": 4 } });
    let b = json!({ "a": 2, "m": { "x": 4, "y": 3 }, "z": 1 });
    let ca = signing::canonicalize(&a).unwrap();
    let cb = signing::canonicalize(&b).unwrap();
    assert_eq!(ca, cb, "same logical payload must produce identical bytes");
}

#[test]
fn test_payload_hash_stable() {
    let p = json!({ "patient_id": "abc", "drug": "metformin" });
    let canonical = signing::canonicalize(&p).unwrap();
    let h1 = signing::payload_hash(&canonical);
    let h2 = signing::payload_hash(&canonical);
    assert_eq!(h1, h2, "hash must be stable");
    assert_eq!(h1.len(), 32, "SHA-256 must be 32 bytes");
}

#[test]
fn test_sign_and_verify_round_trip() {
    let (priv_key, pub_key) = signing::generate_keypair().unwrap();
    let payload = json!({ "record_type": "prescription", "drug": "amoxicillin", "dose": "500mg" });
    let signed = signing::sign_payload(&priv_key, &payload).unwrap();
    signing::verify(&pub_key, &signed.hash, &signed.signature).expect("verify must succeed");
}

#[test]
fn test_signature_fails_on_tampered_payload() {
    let (priv_key, pub_key) = signing::generate_keypair().unwrap();
    let original = json!({ "patient": "X", "amount": 1000 });
    let signed = signing::sign_payload(&priv_key, &original).unwrap();

    let tampered = json!({ "patient": "X", "amount": 9999 });
    let tampered_canonical = signing::canonicalize(&tampered).unwrap();
    let tampered_hash = signing::payload_hash(&tampered_canonical);

    assert!(
        signing::verify(&pub_key, &tampered_hash, &signed.signature).is_err(),
        "tampered payload must fail verification"
    );
}

#[test]
fn test_signature_fails_with_wrong_public_key() {
    let (priv_key1, _) = signing::generate_keypair().unwrap();
    let (_, pub_key2) = signing::generate_keypair().unwrap();
    let payload = json!({ "x": 1 });
    let signed = signing::sign_payload(&priv_key1, &payload).unwrap();

    assert!(
        signing::verify(&pub_key2, &signed.hash, &signed.signature).is_err(),
        "different keypair must fail verification"
    );
}

// ──────────────────────────────────────────────────────────
//  HTTP integration tests — require running Postgres
// ──────────────────────────────────────────────────────────

/// Helper: login as admin and get the admin user_id from /api/auth/me.
pub(crate) async fn admin_user_id(app: &common::TestApp, _csrf: &str) -> String {
    let resp = app
        .client
        .get(app.url("/api/auth/me"))
        .send()
        .await
        .expect("me request");
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value = resp.json().await.expect("me json");
    // MeResponse #[serde(flatten)] user — fields are at the top level.
    body["id"].as_str().unwrap_or("").to_owned()
}

/// Helper: issue a default Ed25519 credential for the given user via admin
/// endpoint, and give them a registered doctor profile. Returns the
/// credential id.
pub(crate) async fn issue_default_credential(
    app: &common::TestApp,
    csrf: &str,
    doctor_user_id: &str,
) -> String {
    let id = issue_key(app, csrf, doctor_user_id).await;
    register_doctor(app, doctor_user_id).await;
    id
}

/// Helper: give `user_id` a default signing key, with no profile, as if they
/// had set up their signature. Nobody can do that for them through the API
/// any more, so the row is written here: a plain key, which the server seals
/// the first time it signs.
pub(crate) async fn issue_key(app: &common::TestApp, _csrf: &str, user_id: &str) -> String {
    let (private_key, public_key) = signing::generate_keypair().expect("keypair");
    // Tests share the admin, so one at a time per user: end the default, then add.
    let mut tx = app.db.begin().await.expect("begin");
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(user_id)
        .execute(&mut *tx)
        .await
        .expect("this user's turn");
    sqlx::query(
        "UPDATE doctor_signature_credentials SET is_default = FALSE \
          WHERE doctor_user_id = $1::uuid AND is_default AND revoked_at IS NULL",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await
    .expect("end the earlier default");
    let id: uuid::Uuid = sqlx::query_scalar(
        "INSERT INTO doctor_signature_credentials (tenant_id, doctor_user_id, credential_type, \
            public_key, encrypted_private_key, is_default, created_by) \
         SELECT tenant_id, id, 'stored_key', $2, $3, TRUE, id FROM users WHERE id = $1::uuid \
         RETURNING id",
    )
    .bind(user_id)
    .bind(public_key.as_slice())
    .bind(private_key.as_slice())
    .fetch_one(&mut *tx)
    .await
    .expect("credential");
    tx.commit().await.expect("commit");
    id.to_string()
}

/// Helper: give `user_id` a registered doctor profile allowed to sign every
/// certificate. A signature is a registered practitioner's (NMC), so the
/// server refuses a signer with no registration on their profile.
pub(crate) async fn register_doctor(app: &common::TestApp, user_id: &str) {
    sqlx::query(
        "INSERT INTO doctor_profiles (tenant_id, user_id, display_name, mci_number, \
            can_sign_mlc, can_sign_death_certificate, can_sign_fitness_certificate) \
         SELECT u.tenant_id, u.id, u.username, 'NMC-TEST-' || left(u.id::text, 8), true, true, true \
           FROM users u WHERE u.id = $1::uuid \
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET \
            mci_number = COALESCE(doctor_profiles.mci_number, EXCLUDED.mci_number), \
            is_active = true, registration_revoked = false, registration_valid_until = NULL, \
            can_sign_mlc = true, \
            can_sign_death_certificate = true, can_sign_fitness_certificate = true",
    )
    .bind(user_id)
    .execute(&app.db)
    .await
    .expect("doctor profile");
}

/// Helper: a prescription written by `doctor_user_id`. The server signs the
/// record it reads, not a payload the client sends, so a signature needs a
/// real record, and a primary signature one this doctor wrote.
pub(crate) async fn doctor_prescription(app: &common::TestApp, doctor_user_id: &str) -> String {
    let doctor_id = uuid::Uuid::parse_str(doctor_user_id).expect("admin id");
    let tenant_id: uuid::Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE id = $1")
        .bind(doctor_id)
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let uhid = format!("SIG{}", &uuid::Uuid::new_v4().simple().to_string()[..10]);
    let patient_id: uuid::Uuid = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
         VALUES ($1, $2, 'Qrtestpatient', 'Verifyonly', 'female', '9990003003') RETURNING id",
    )
    .bind(tenant_id)
    .bind(&uhid)
    .fetch_one(&app.db)
    .await
    .expect("insert patient");
    let encounter_id: uuid::Uuid = sqlx::query_scalar(
        "INSERT INTO encounters (tenant_id, patient_id, encounter_type, doctor_id) \
         VALUES ($1, $2, 'opd'::encounter_type, $3) RETURNING id",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .bind(doctor_id)
    .fetch_one(&app.db)
    .await
    .expect("insert encounter");
    let prescription_id: uuid::Uuid = sqlx::query_scalar(
        "INSERT INTO prescriptions (tenant_id, encounter_id, doctor_id, patient_id) \
         VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(tenant_id)
    .bind(encounter_id)
    .bind(doctor_id)
    .bind(patient_id)
    .fetch_one(&app.db)
    .await
    .expect("insert prescription");
    prescription_id.to_string()
}

/// Helper: open `record_id` on the review screen as the admin. Signing needs
/// a review of the same content, by the same signer, within 30 minutes.
pub(crate) async fn review(app: &common::TestApp, csrf: &str, record_type: &str, record_id: &str) {
    let resp = app
        .client
        .post(app.url("/api/signatures/review"))
        .header("x-csrf-token", csrf)
        .json(&json!({ "record_type": record_type, "record_id": record_id }))
        .send()
        .await
        .expect("review");
    assert_eq!(resp.status(), StatusCode::OK, "review of {record_type}");
}

/// Admin signed in and stepped up: a signature needs the password again
/// within five minutes, not only a session.
pub(crate) async fn signer_session(app: &common::TestApp) -> String {
    let csrf = app.login_admin().await;
    app.step_up(&app.client, &csrf, "admin123").await;
    csrf
}

/// A session alone does not sign. A ward computer left signed in must not be
/// able to sign as its owner: without a fresh step-up the server refuses with
/// `step_up_required`, which the web client turns into the password prompt.
#[tokio::test]
async fn signing_without_a_fresh_step_up_is_refused() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let admin_id = admin_user_id(&app, &csrf).await;
    issue_default_credential(&app, &csrf, &admin_id).await;
    let record_id = doctor_prescription(&app, &admin_id).await;

    let resp = app
        .client
        .post(app.url("/api/signatures/sign"))
        .header("x-csrf-token", &csrf)
        .json(&json!({ "record_type": "prescription", "record_id": record_id }))
        .send()
        .await
        .expect("sign request");
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    let body: serde_json::Value = resp.json().await.expect("json");
    assert_eq!(body["error"], "step_up_required", "{body}");
    let rows: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM signed_records WHERE record_id = $1::uuid")
            .bind(&record_id)
            .fetch_one(&app.db)
            .await
            .expect("count");
    assert_eq!(rows, 0, "a refused signature writes nothing");
}

// Note: a "sign without any credential returns 400" test is omitted
// because the dev-DB is persistent across test runs and unrelated tests
// create credentials for the admin user. The error path itself is
// exercised at the type level — see `signing::sign_payload` errors and
// the `cred_row.ok_or_else` branch in routes/signatures.rs.

#[tokio::test]
async fn test_sign_with_credential_succeeds() {
    let app = common::spawn_app().await;
    let csrf = signer_session(&app).await;
    let admin_id = admin_user_id(&app, &csrf).await;
    let _cred_id = issue_default_credential(&app, &csrf, &admin_id).await;

    let record_id = doctor_prescription(&app, &admin_id).await;
    review(&app, &csrf, "prescription", &record_id).await;
    let resp = app
        .client
        .post(app.url("/api/signatures/sign"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "record_type": "prescription",
            "record_id": record_id,
            "payload": { "drug": "metformin", "dose": "500mg" },
            "signer_role": "primary",
            "legal_class": "clinical",
        }))
        .send()
        .await
        .expect("sign request");

    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value = resp.json().await.expect("sign json");
    assert!(body["signed_record"]["id"].is_string());
    assert!(body["payload_hash_hex"].is_string());
    assert!(body["signature_hex"].is_string());
    assert_eq!(body["signed_record"]["record_type"], "prescription");
    assert_eq!(body["signed_record"]["legal_class"], "clinical");
    assert_eq!(body["signed_record"]["signer_role"], "primary");
}

#[tokio::test]
async fn test_verify_endpoint_round_trip() {
    let app = common::spawn_app().await;
    let csrf = signer_session(&app).await;
    let admin_id = admin_user_id(&app, &csrf).await;
    issue_default_credential(&app, &csrf, &admin_id).await;

    let record_id = doctor_prescription(&app, &admin_id).await;
    review(&app, &csrf, "prescription", &record_id).await;

    // Sign
    let sign_resp = app
        .client
        .post(app.url("/api/signatures/sign"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "record_type": "prescription",
            "record_id": record_id,
        }))
        .send()
        .await
        .expect("sign");
    assert_eq!(sign_resp.status(), StatusCode::OK);
    let sign_body: serde_json::Value = sign_resp.json().await.unwrap();
    let signed_record_id = sign_body["signed_record"]["id"].as_str().unwrap();

    // Verify against the payload the server signed → success
    let v_resp = app
        .client
        .post(app.url("/api/signatures/verify"))
        .header("x-csrf-token", &csrf)
        .json(&json!({ "signed_record_id": signed_record_id }))
        .send()
        .await
        .expect("verify");
    assert_eq!(v_resp.status(), StatusCode::OK);
    let v_body: serde_json::Value = v_resp.json().await.unwrap();
    assert_eq!(v_body["verified"], true, "verify must succeed");
    assert_eq!(v_body["credential_revoked"], false);
    assert_eq!(
        v_body["recomputed_hash_hex"], v_body["stored_hash_hex"],
        "hashes must match"
    );

    // Verify with TAMPERED payload → fail
    let tampered = json!({ "record_type": "prescription", "notes": "dose changed after signing" });
    let t_resp = app
        .client
        .post(app.url("/api/signatures/verify"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "signed_record_id": signed_record_id,
            "payload": tampered,
        }))
        .send()
        .await
        .expect("verify tampered");
    assert_eq!(t_resp.status(), StatusCode::OK);
    let t_body: serde_json::Value = t_resp.json().await.unwrap();
    assert_eq!(t_body["verified"], false, "tampered must fail");
    assert_ne!(
        t_body["recomputed_hash_hex"], t_body["stored_hash_hex"],
        "hashes must differ"
    );
}

#[tokio::test]
async fn test_revoked_credential_cannot_sign() {
    let app = common::spawn_app().await;
    let csrf = signer_session(&app).await;
    let admin_id = admin_user_id(&app, &csrf).await;
    let cred_id = issue_default_credential(&app, &csrf, &admin_id).await;

    // Revoke the credential
    let r_resp = app
        .client
        .post(app.url(&format!(
            "/api/admin/signature-credentials/{cred_id}/revoke"
        )))
        .header("x-csrf-token", &csrf)
        .json(&json!({ "reason": "compromised" }))
        .send()
        .await
        .expect("revoke");
    assert_eq!(r_resp.status(), StatusCode::OK);

    // Attempt sign with the now-revoked default → 400
    let fresh = doctor_prescription(&app, &admin_id).await;
    review(&app, &csrf, "prescription", &fresh).await;
    let sign_resp = app
        .client
        .post(app.url("/api/signatures/sign"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "record_type": "prescription",
            "record_id": fresh,
        }))
        .send()
        .await
        .expect("sign-after-revoke");
    assert_eq!(
        sign_resp.status(),
        StatusCode::BAD_REQUEST,
        "sign with revoked credential must fail"
    );
}

#[tokio::test]
async fn test_co_signer_creates_separate_row() {
    let app = common::spawn_app().await;
    let csrf = signer_session(&app).await;
    let admin_id = admin_user_id(&app, &csrf).await;
    issue_default_credential(&app, &csrf, &admin_id).await;

    let record_id = doctor_prescription(&app, &admin_id).await;
    review(&app, &csrf, "prescription", &record_id).await;

    // Primary sign
    let p_resp = app
        .client
        .post(app.url("/api/signatures/sign"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "record_type": "prescription",
            "record_id": record_id,
            "signer_role": "primary",
        }))
        .send()
        .await
        .expect("primary sign");
    assert_eq!(p_resp.status(), StatusCode::OK);
    let p_body: serde_json::Value = p_resp.json().await.expect("primary json");
    let primary_sig_id: uuid::Uuid = p_body["signed_record"]["id"]
        .as_str()
        .expect("primary sig id")
        .parse()
        .expect("primary sig uuid");

    // Distinct supervising doctor co-signs; primary pointer stays intact (#5272).
    let co = co_signer_for_rx(&app, &csrf, &record_id).await;
    let w = (&co.client, co.csrf.as_str());
    assert_eq!(
        rx_sig(w, &app, &record_id, "/api/signatures/review", "co_signer").await,
        StatusCode::OK
    );
    assert_eq!(
        rx_sig(w, &app, &record_id, "/api/signatures/sign", "co_signer").await,
        StatusCode::OK
    );

    let (is_signed, pointer): (bool, Option<uuid::Uuid>) =
        sqlx::query_as("SELECT is_signed, signed_record_id FROM prescriptions WHERE id = $1")
            .bind(record_id.parse::<uuid::Uuid>().expect("record uuid"))
            .fetch_one(&app.db)
            .await
            .expect("prescription row");
    assert!(is_signed, "record remains marked signed");
    assert_eq!(
        pointer,
        Some(primary_sig_id),
        "co-sign must not overwrite the primary signed_record_id pointer (#5272)"
    );

    // List signatures for the record — must be 2 rows in chronological order
    let list_resp = app
        .client
        .get(app.url(&format!(
            "/api/signatures/list?record_type=prescription&record_id={record_id}"
        )))
        .send()
        .await
        .expect("list sigs");
    assert_eq!(list_resp.status(), StatusCode::OK);
    let list_body: serde_json::Value = list_resp.json().await.unwrap();
    let arr = list_body.as_array().expect("array");
    assert_eq!(arr.len(), 2, "must have 2 signed_records rows");

    let roles: Vec<&str> = arr
        .iter()
        .map(|r| r["signer_role"].as_str().unwrap())
        .collect();
    assert!(roles.contains(&"primary"));
    assert!(roles.contains(&"co_signer"));
}

/// Helper: provision a registered, stepped-up doctor with co-sign permission for `rx_id`.
async fn co_signer_for_rx(app: &common::TestApp, csrf: &str, rx_id: &str) -> common::Staff {
    let s = common::provision_staff_with(
        app,
        csrf,
        "doctor",
        &[medbrains_core::permissions::doctor::signature::CO_SIGN],
        &[],
    )
    .await;
    issue_default_credential(app, csrf, &s.user_id.to_string()).await;
    app.step_up(&s.client, &s.csrf, &s.password).await;
    let (tid, pid): (uuid::Uuid, uuid::Uuid) =
        sqlx::query_as("SELECT tenant_id, patient_id FROM prescriptions WHERE id = $1::uuid")
            .bind(rx_id)
            .fetch_one(&app.db)
            .await
            .expect("rx patient");
    crate::signable_types_test::attend(app, tid, pid, s.user_id).await;
    s
}

/// Helper: POST `path` for a prescription signature action and return its status.
async fn rx_sig(
    who: (&reqwest::Client, &str),
    app: &common::TestApp,
    id: &str,
    path: &str,
    role: &str,
) -> StatusCode {
    let body = json!({ "record_type": "prescription", "record_id": id, "signer_role": role });
    crate::signable_types_test::post(who.0, app, who.1, path, body)
        .await
        .0
}

#[tokio::test]
async fn test_signature_dedup_caps_and_role_policy() {
    let app = common::spawn_app_as_request_role().await;
    let csrf = signer_session(&app).await;
    let admin_id = admin_user_id(&app, &csrf).await;
    issue_default_credential(&app, &csrf, &admin_id).await;
    let rx = doctor_prescription(&app, &admin_id).await;
    let co1 = co_signer_for_rx(&app, &csrf, &rx).await;
    let co2 = co_signer_for_rx(&app, &csrf, &rx).await;
    let (rev, sign) = ("/api/signatures/review", "/api/signatures/sign");
    let (ok, conflict, forbid) = (StatusCode::OK, StatusCode::CONFLICT, StatusCode::FORBIDDEN);
    let (adm, w1, w2) = (
        (&app.client, csrf.as_str()),
        (&co1.client, co1.csrf.as_str()),
        (&co2.client, co2.csrf.as_str()),
    );

    assert_eq!(rx_sig(w1, &app, &rx, rev, "co_signer").await, conflict);
    assert_eq!(rx_sig(w1, &app, &rx, rev, "witness").await, forbid);
    assert_eq!(rx_sig(w1, &app, &rx, sign, "witness").await, forbid);
    review(&app, &csrf, "prescription", &rx).await;
    assert_eq!(rx_sig(adm, &app, &rx, sign, "primary").await, ok);
    assert_eq!(rx_sig(adm, &app, &rx, rev, "primary").await, conflict);
    assert_eq!(rx_sig(adm, &app, &rx, rev, "co_signer").await, conflict);
    assert_eq!(rx_sig(w1, &app, &rx, rev, "co_signer").await, ok);
    assert_eq!(rx_sig(w1, &app, &rx, sign, "co_signer").await, ok);
    assert_eq!(rx_sig(w1, &app, &rx, rev, "co_signer").await, conflict);
    assert_eq!(rx_sig(w2, &app, &rx, rev, "co_signer").await, conflict);
}

#[tokio::test]
async fn test_sign_invalid_role_rejected() {
    let app = common::spawn_app().await;
    let csrf = signer_session(&app).await;
    let admin_id = admin_user_id(&app, &csrf).await;
    issue_default_credential(&app, &csrf, &admin_id).await;

    let resp = app
        .client
        .post(app.url("/api/signatures/sign"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "record_type": "prescription",
            "record_id": uuid::Uuid::new_v4().to_string(),
            "payload": { "x": 1 },
            "signer_role": "INVALID_ROLE",
        }))
        .send()
        .await
        .expect("sign invalid role");
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn test_sign_invalid_legal_class_rejected() {
    let app = common::spawn_app().await;
    let csrf = signer_session(&app).await;
    let admin_id = admin_user_id(&app, &csrf).await;
    issue_default_credential(&app, &csrf, &admin_id).await;

    let resp = app
        .client
        .post(app.url("/api/signatures/sign"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "record_type": "prescription",
            "record_id": uuid::Uuid::new_v4().to_string(),
            "payload": { "x": 1 },
            "legal_class": "totally_made_up_class",
        }))
        .send()
        .await
        .expect("sign invalid class");
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
}
