//! The blood bank's statutory gates, through the real API.
//!
//! D&C Rules Part XII-B / NACO: no unit leaves quarantine until HIV, HBsAg,
//! HCV, syphilis and malaria are all non-reactive; a reactive result is final.
//! NBTC: a deferred donor, or one inside the 90/120-day whole-blood interval,
//! is not bled. AABB/NABH: a red-cell unit is issued on a compatible
//! crossmatch for that patient and unit, or as emergency O-negative by a
//! holder of the override, with a reason, on the audit log. IPSG-1: the
//! wristband is checked against the unit's patient before it is hung.

use crate::common;

use reqwest::{Client, Method, StatusCode};
use serde_json::{Value, json};
use uuid::Uuid;

const MARKERS: [&str; 5] = ["hiv", "hbsag", "hcv", "syphilis", "malaria"];

async fn call(
    app: &common::TestApp,
    client: &Client,
    csrf: &str,
    method: Method,
    path: &str,
    body: Value,
) -> (StatusCode, Value) {
    let resp = client
        .request(method, app.url(path))
        .header("x-csrf-token", csrf)
        .json(&body)
        .send()
        .await
        .expect("request");
    let status = resp.status();
    (status, resp.json().await.unwrap_or(Value::Null))
}

async fn ok(app: &common::TestApp, csrf: &str, method: Method, path: &str, body: Value) -> Value {
    let (status, v) = call(app, &app.client, csrf, method, path, body).await;
    assert!(status.is_success(), "{path} → {status}: {v}");
    v
}

fn tag() -> String {
    Uuid::new_v4().simple().to_string()[..8].to_owned()
}

async fn admin_tenant(app: &common::TestApp) -> (Uuid, Uuid) {
    sqlx::query_as("SELECT tenant_id, id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("admin")
}

async fn donor(app: &common::TestApp, csrf: &str, group: &str, gender: &str) -> String {
    let d = ok(
        app,
        csrf,
        Method::POST,
        "/api/blood-bank/donors",
        json!({ "donor_number": format!("BBS-{}", tag()), "first_name": "Safety",
                "last_name": "Donor", "blood_group": group, "gender": gender,
                "date_of_birth": "1990-01-01" }),
    )
    .await;
    d["id"].as_str().expect("donor id").to_owned()
}

async fn donation(app: &common::TestApp, csrf: &str, donor_id: &str) -> String {
    let d = ok(
        app,
        csrf,
        Method::POST,
        &format!("/api/blood-bank/donors/{donor_id}/donations"),
        json!({ "bag_number": format!("BBS-BAG-{}", tag()), "volume_ml": 450,
                "weight_kg": 60.0, "hemoglobin_g_dl": 13.5, "systolic_bp": 120, "diastolic_bp": 80, "pulse": 72 }),
    )
    .await;
    d["id"].as_str().expect("donation id").to_owned()
}

async fn component(
    app: &common::TestApp,
    csrf: &str,
    donation_id: &str,
    group: &str,
    ct: &str,
) -> Value {
    let expiry = (chrono::Utc::now() + chrono::Duration::days(30)).to_rfc3339();
    ok(
        app,
        csrf,
        Method::POST,
        "/api/blood-bank/components",
        json!({ "donation_id": donation_id, "component_type": ct,
                "bag_number": format!("BBS-C-{}", tag()), "blood_group": group,
                "volume_ml": 250, "expiry_at": expiry }),
    )
    .await
}

async fn record_tti(
    app: &common::TestApp,
    csrf: &str,
    donation_id: &str,
    results: &[(&str, &str)],
) -> (StatusCode, Value) {
    let body = json!({ "results": results.iter()
        .map(|(m, r)| json!({ "marker": m, "result": r, "method": "ELISA" }))
        .collect::<Vec<_>>() });
    call(
        app,
        &app.client,
        csrf,
        Method::POST,
        &format!("/api/blood-bank/donations/{donation_id}/tti"),
        body,
    )
    .await
}

async fn set_status(app: &common::TestApp, csrf: &str, id: &str, status: &str) -> StatusCode {
    call(
        app,
        &app.client,
        csrf,
        Method::PUT,
        &format!("/api/blood-bank/components/{id}/status"),
        json!({ "status": status }),
    )
    .await
    .0
}

/// A screened, released unit of the given group and type.
async fn cleared_unit(app: &common::TestApp, csrf: &str, group: &str, ct: &str) -> String {
    let donor_id = donor(app, csrf, group, "male").await;
    let donation_id = donation(app, csrf, &donor_id).await;
    let all: Vec<(&str, &str)> = MARKERS.iter().map(|m| (*m, "non_reactive")).collect();
    assert!(
        record_tti(app, csrf, &donation_id, &all)
            .await
            .0
            .is_success()
    );
    let unit = component(app, csrf, &donation_id, group, ct).await;
    let id = unit["id"].as_str().expect("component id").to_owned();
    assert_eq!(
        set_status(app, csrf, &id, "available").await,
        StatusCode::OK
    );
    id
}

async fn audited(app: &common::TestApp, action: &str, entity: &str) -> i64 {
    sqlx::query_scalar(
        "SELECT count(*) FROM audit_log WHERE action = $1 AND entity_id::text = $2 \
           AND created_at > now() - interval '10 minutes'",
    )
    .bind(action)
    .bind(entity)
    .fetch_one(&app.db)
    .await
    .expect("audit count")
}

async fn patient(app: &common::TestApp, tenant: Uuid, group: &str) -> (Uuid, String) {
    let uhid = format!("UH-BBS-{}", tag());
    let id = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone, blood_group) \
         VALUES ($1, $2, 'Safety', 'Patient', 'female', '9000000077', $3::blood_group) RETURNING id",
    )
    .bind(tenant)
    .bind(&uhid)
    .bind(group)
    .fetch_one(&app.db)
    .await
    .expect("patient");
    (id, uhid)
}

/// Create an active staff user of the given role in the admin's tenant.
async fn staff_user(app: &common::TestApp, admin: Uuid, role: &str) -> Uuid {
    let t = tag();
    sqlx::query_scalar(
        "INSERT INTO users (tenant_id, username, email, password_hash, full_name, role) \
         SELECT tenant_id, 'bbs_' || $2, 'bbs_' || $2 || '@e2e.medbrains.localhost', password_hash, \
                'Verifier ' || $2, $3::user_role FROM users WHERE id = $1 RETURNING id",
    )
    .bind(admin)
    .bind(&t)
    .bind(role)
    .fetch_one(&app.db)
    .await
    .expect("staff user")
}

/// Two distinct active clinical verifiers (`doctor`, `nurse`) in the admin's tenant.
async fn two_verifiers(app: &common::TestApp, admin: Uuid) -> (Uuid, Uuid) {
    (
        staff_user(app, admin, "doctor").await,
        staff_user(app, admin, "nurse").await,
    )
}

fn issue_body(patient: Uuid, unit: &str, a: Uuid, b: Uuid) -> Value {
    json!({ "patient_id": patient, "component_id": unit,
            "patient_verified_by": a, "product_verified_by": b })
}

async fn crossmatch(app: &common::TestApp, csrf: &str, patient: Uuid, group: &str, unit: &str) {
    let xm = ok(
        app,
        csrf,
        Method::POST,
        "/api/blood-bank/crossmatch",
        json!({ "patient_id": patient, "blood_group": group }),
    )
    .await;
    ok(
        app,
        csrf,
        Method::PUT,
        &format!(
            "/api/blood-bank/crossmatch/{}",
            xm["id"].as_str().expect("xm id")
        ),
        json!({ "status": "compatible", "result": "compatible", "component_id": unit }),
    )
    .await;
}

#[tokio::test]
async fn a_unit_is_released_only_when_all_five_markers_are_non_reactive() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let donor_id = donor(&app, &csrf, "o_positive", "male").await;
    let donation_id = donation(&app, &csrf, &donor_id).await;
    let unit = component(&app, &csrf, &donation_id, "o_positive", "prbc").await;
    let id = unit["id"].as_str().expect("id").to_owned();
    assert_eq!(unit["tti_status"], "pending");

    assert_eq!(
        set_status(&app, &csrf, &id, "available").await,
        StatusCode::CONFLICT,
        "unscreened"
    );
    assert_eq!(
        audited(&app, "blood_bank.release_refused", &id).await,
        1,
        "the refusal is audited"
    );

    let four: Vec<(&str, &str)> = MARKERS[..4].iter().map(|m| (*m, "non_reactive")).collect();
    let (_, panel) = record_tti(&app, &csrf, &donation_id, &four).await;
    assert_eq!(panel["status"], "incomplete");
    assert_eq!(panel["outstanding"], json!(["malaria"]));
    assert_eq!(
        set_status(&app, &csrf, &id, "available").await,
        StatusCode::CONFLICT,
        "four of five"
    );

    let (_, panel) = record_tti(&app, &csrf, &donation_id, &[("malaria", "indeterminate")]).await;
    assert_eq!(
        panel["status"], "incomplete",
        "indeterminate is not non-reactive"
    );
    let (_, panel) = record_tti(&app, &csrf, &donation_id, &[("malaria", "non_reactive")]).await;
    assert_eq!(
        panel["status"], "cleared",
        "a re-test replaces an indeterminate"
    );
    assert_eq!(
        set_status(&app, &csrf, &id, "available").await,
        StatusCode::OK
    );
}

#[tokio::test]
async fn a_reactive_marker_quarantines_defers_the_donor_and_is_final() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let donor_id = donor(&app, &csrf, "b_positive", "female").await;
    let donation_id = donation(&app, &csrf, &donor_id).await;
    let unit = component(&app, &csrf, &donation_id, "b_positive", "prbc").await;
    let id = unit["id"].as_str().expect("id").to_owned();

    let (status, panel) = record_tti(&app, &csrf, &donation_id, &[("hbsag", "reactive")]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(panel["status"], "reactive");
    let (unit_status, deferred): (String, bool) = sqlx::query_as(
        "SELECT c.status::text, d.is_deferred FROM blood_components c \
           JOIN blood_donations dn ON dn.id = c.donation_id JOIN blood_donors d ON d.id = dn.donor_id \
          WHERE c.id = $1::uuid",
    )
    .bind(&id)
    .fetch_one(&app.db)
    .await
    .expect("unit + donor");
    assert_eq!(unit_status, "quarantined");
    assert!(deferred, "the donor is deferred");

    let (status, _) = record_tti(&app, &csrf, &donation_id, &[("hbsag", "non_reactive")]).await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "a reactive result cannot be cleared"
    );
    assert_eq!(
        audited(&app, "blood_bank.tti_overwrite_refused", &donation_id).await,
        1
    );
    assert_eq!(
        set_status(&app, &csrf, &id, "available").await,
        StatusCode::CONFLICT
    );

    // The deferral holds at the next collection.
    let (status, _) = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        &format!("/api/blood-bank/donors/{donor_id}/donations"),
        json!({ "bag_number": format!("BBS-BAG-{}", tag()), "volume_ml": 450,
                "weight_kg": 60.0, "hemoglobin_g_dl": 13.5, "systolic_bp": 120, "diastolic_bp": 80, "pulse": 72 }),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "a deferred donor is not bled");

    // Nor is a TTI-reactive donor reinstated from the deferral screen.
    let (status, _) = call(
        &app,
        &app.client,
        &csrf,
        Method::PUT,
        &format!("/api/blood-bank/donors/{donor_id}/deferral"),
        json!({ "deferred": false, "reason": "looks fine" }),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "reactive donors stay deferred"
    );
}

#[tokio::test]
async fn whole_blood_is_not_collected_inside_the_minimum_interval() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let man = donor(&app, &csrf, "a_positive", "male").await;
    donation(&app, &csrf, &man).await;
    let (status, body) = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        &format!("/api/blood-bank/donors/{man}/donations"),
        json!({ "bag_number": format!("BBS-BAG-{}", tag()), "volume_ml": 450,
                "weight_kg": 60.0, "hemoglobin_g_dl": 13.5, "systolic_bp": 120, "diastolic_bp": 80, "pulse": 72 }),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "same day: {body}");
    assert_eq!(audited(&app, "blood_bank.donation_refused", &man).await, 1);

    // A woman who declared a donation 100 days ago waits 120; at 130 she may give.
    let woman = donor(&app, &csrf, "a_positive", "female").await;
    let set_last = |days: i32| {
        sqlx::query("UPDATE blood_donors SET last_donation_date = CURRENT_DATE - $2::int WHERE id = $1::uuid")
            .bind(woman.clone())
            .bind(days)
    };
    set_last(100).execute(&app.db).await.expect("last donation");
    let path = format!("/api/blood-bank/donors/{woman}/donations");
    let bag = || {
        json!({ "bag_number": format!("BBS-BAG-{}", tag()), "volume_ml": 450,
                "weight_kg": 60.0, "hemoglobin_g_dl": 13.5, "systolic_bp": 120, "diastolic_bp": 80, "pulse": 72 })
    };
    assert_eq!(
        call(&app, &app.client, &csrf, Method::POST, &path, bag())
            .await
            .0,
        StatusCode::CONFLICT
    );
    set_last(130).execute(&app.db).await.expect("last donation");
    assert_eq!(
        call(&app, &app.client, &csrf, Method::POST, &path, bag())
            .await
            .0,
        StatusCode::OK
    );
}

#[tokio::test]
async fn issue_needs_a_crossmatch_or_an_audited_emergency_o_negative_release() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin) = admin_tenant(&app).await;
    let (a, b) = two_verifiers(&app, admin).await;
    let (pt, _) = patient(&app, tenant, "a_positive").await;

    let o_pos = cleared_unit(&app, &csrf, "o_positive", "prbc").await;
    let (status, body) = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        issue_body(pt, &o_pos, a, b),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "no crossmatch: {body}");
    assert_eq!(audited(&app, "blood_bank.issue_refused", &o_pos).await, 1);

    let mut emergency = issue_body(pt, &o_pos, a, b);
    emergency["emergency_release"] = json!(true);
    emergency["emergency_reason"] = json!("Massive PPH, Dr Rao, group pending");
    let (status, _) = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        emergency,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "emergency release is O-negative only"
    );

    let o_neg = cleared_unit(&app, &csrf, "o_negative", "prbc").await;
    let mut no_reason = issue_body(pt, &o_neg, a, b);
    no_reason["emergency_release"] = json!(true);
    let (status, _) = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        no_reason,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "a reason is mandatory");

    let mut released = issue_body(pt, &o_neg, a, b);
    released["emergency_release"] = json!(true);
    released["emergency_reason"] = json!("Massive PPH, Dr Rao, group pending");
    let record = ok(
        &app,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        released,
    )
    .await;
    assert_eq!(record["emergency_release"], true);
    let record_id = record["id"].as_str().expect("record id");
    assert_eq!(
        audited(
            &app,
            "blood_bank.emergency_uncrossmatched_release",
            record_id
        )
        .await,
        1
    );

    // The ordinary path: a compatible crossmatch for this patient and unit.
    crossmatch(&app, &csrf, pt, "a_positive", &o_pos).await;
    let record = ok(
        &app,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        issue_body(pt, &o_pos, a, b),
    )
    .await;
    assert!(
        record["crossmatch_id"].is_string(),
        "the crossmatch is recorded on the issue"
    );

    // Plasma is issued on ABO group, not crossmatched.
    let ffp = cleared_unit(&app, &csrf, "a_positive", "ffp").await;
    ok(
        &app,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        issue_body(pt, &ffp, a, b),
    )
    .await;

    // Without the override permission, asking for it is a 403 — never a release.
    let dept: Uuid = sqlx::query_scalar("SELECT id FROM departments WHERE tenant_id = $1 LIMIT 1")
        .bind(tenant)
        .fetch_one(&app.db)
        .await
        .expect("department");
    let t = tag();
    let (username, password) = (format!("bbt_{t}"), format!("Bbt#Key{t}Aa9"));
    ok(
        &app,
        &csrf,
        Method::POST,
        "/api/setup/users",
        json!({
        "username": username, "email": format!("{username}@example.test"), "password": password,
        "full_name": format!("Tech {t}"), "role": "blood_bank_tech", "department_ids": [dept] }),
    )
    .await;
    sqlx::query(
        "UPDATE users SET access_matrix = jsonb_build_object('extra', '[]'::jsonb, \
           'denied', jsonb_build_array('blood_bank.transfusion.emergency_release')) \
         WHERE username = $1",
    )
    .bind(&username)
    .execute(&app.db)
    .await
    .expect("deny the override");
    let tech = Client::builder()
        .cookie_store(true)
        .build()
        .expect("client");
    let login: Value = tech
        .post(app.url("/api/auth/login"))
        .json(&json!({ "username": username, "password": password }))
        .send()
        .await
        .expect("login")
        .json()
        .await
        .expect("login json");
    let tech_csrf = login["csrf_token"].as_str().unwrap_or("").to_owned();
    let o_neg2 = cleared_unit(&app, &csrf, "o_negative", "prbc").await;
    let mut asked = issue_body(pt, &o_neg2, a, b);
    asked["emergency_release"] = json!(true);
    asked["emergency_reason"] = json!("trauma bay");
    let (status, _) = call(
        &app,
        &tech,
        &tech_csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        asked,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn the_wristband_must_be_the_unit_patients_before_the_unit_is_hung() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin) = admin_tenant(&app).await;
    let (a, other) = two_verifiers(&app, admin).await;
    let (pt, uhid) = patient(&app, tenant, "a_positive").await;
    let encounter: Uuid = sqlx::query_scalar(
        "INSERT INTO encounters (tenant_id, patient_id, encounter_type) VALUES ($1, $2, 'ipd') RETURNING id",
    )
    .bind(tenant)
    .bind(pt)
    .fetch_one(&app.db)
    .await
    .expect("encounter");
    let admission: Uuid = sqlx::query_scalar(
        "INSERT INTO admissions (tenant_id, encounter_id, patient_id, admitting_doctor) \
         VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(tenant)
    .bind(encounter)
    .bind(pt)
    .bind(admin)
    .fetch_one(&app.db)
    .await
    .expect("admission");

    let unit = cleared_unit(&app, &csrf, "o_positive", "prbc").await;
    let bag: String =
        sqlx::query_scalar("SELECT bag_number FROM blood_components WHERE id = $1::uuid")
            .bind(&unit)
            .fetch_one(&app.db)
            .await
            .expect("bag");
    let hang = |wristband: &str| {
        json!({
        "product_type": "prbc", "bag_number": bag, "blood_group": "O+", "volume_ml": 250,
        "expiry_date": (chrono::Utc::now() + chrono::Duration::days(20)).date_naive().to_string(),
        "crossmatch_compatible": true, "consent_on_file": true,
        "product_verified_by_id": other, "wristband_uhid": wristband })
    };
    let path = format!("/api/ipd/admissions/{admission}/transfusions");

    let (status, _) = call(&app, &app.client, &csrf, Method::POST, &path, hang(&uhid)).await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "a unit the bank never issued is not hung"
    );

    crossmatch(&app, &csrf, pt, "a_positive", &unit).await;
    ok(
        &app,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        issue_body(pt, &unit, a, other),
    )
    .await;

    let (status, _) = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        &path,
        hang("UH-SOMEONE-ELSE"),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "wrong wristband");
    assert_eq!(
        audited(
            &app,
            "blood_bank.bedside_wrong_patient",
            &admission.to_string()
        )
        .await,
        1
    );
    let (status, _) = call(&app, &app.client, &csrf, Method::POST, &path, hang(" ")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "no wristband scanned");

    let started = ok(&app, &csrf, Method::POST, &path, hang(&uhid.to_lowercase())).await;
    assert!(started["transfusion_start_time"].is_string());
}

#[tokio::test]
async fn screening_at_the_couch_and_a_manual_deferral_gate_the_collection() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let d = donor(&app, &csrf, "o_positive", "female").await;
    let path = format!("/api/blood-bank/donors/{d}/donations");
    let collect = |weight: f64, hb: f64, ml: i32| {
        json!({ "bag_number": format!("BBS-BAG-{}", tag()), "volume_ml": ml,
                "weight_kg": weight, "hemoglobin_g_dl": hb, "systolic_bp": 120, "diastolic_bp": 80, "pulse": 72 })
    };
    let (app_ref, csrf_ref) = (&app, csrf.as_str());
    let path_ref = path.as_str();
    let post = move |body: Value| {
        call(
            app_ref,
            &app_ref.client,
            csrf_ref,
            Method::POST,
            path_ref,
            body,
        )
    };

    let (status, body) = post(collect(60.0, 12.0, 450)).await;
    assert_eq!(status, StatusCode::CONFLICT, "Hb 12.0: {body}");
    assert_eq!(
        post(collect(50.0, 13.0, 450)).await.0,
        StatusCode::CONFLICT,
        "50 kg, 450 ml"
    );
    let unmeasured = json!({ "bag_number": format!("BBS-BAG-{}", tag()), "volume_ml": 350 });
    assert_eq!(
        post(unmeasured).await.0,
        StatusCode::CONFLICT,
        "not measured"
    );

    let deferral = format!("/api/blood-bank/donors/{d}/deferral");
    let until = (chrono::Utc::now() + chrono::Duration::days(30))
        .date_naive()
        .to_string();
    let deferral_ref = deferral.as_str();
    let put = move |body: Value| {
        call(
            app_ref,
            &app_ref.client,
            csrf_ref,
            Method::PUT,
            deferral_ref,
            body,
        )
    };
    assert_eq!(
        put(json!({ "deferred": true, "until": until, "reason": " " }))
            .await
            .0,
        StatusCode::BAD_REQUEST,
        "a reason is required"
    );
    let (status, deferred) =
        put(json!({ "deferred": true, "until": until, "reason": "Tattoo 2 months ago" })).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(deferred["is_deferred"], true);
    assert_eq!(
        post(collect(60.0, 13.5, 450)).await.0,
        StatusCode::CONFLICT,
        "deferred"
    );
    assert_eq!(audited(&app, "blood_bank.donor_deferred", &d).await, 1);

    let (status, _) = put(json!({ "deferred": false, "reason": "MO review: fit" })).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(audited(&app, "blood_bank.donor_reinstated", &d).await, 1);
    assert_eq!(
        post(collect(50.0, 13.0, 350)).await.0,
        StatusCode::OK,
        "50 kg, 350 ml"
    );
}

#[tokio::test]
async fn red_cells_are_not_issued_on_a_group_discrepancy() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin) = admin_tenant(&app).await;
    let (a, other) = two_verifiers(&app, admin).await;
    let (pt, _) = patient(&app, tenant, "a_positive").await;
    let unit = cleared_unit(&app, &csrf, "o_positive", "prbc").await;
    // The sample groups as B+, the record says A+.
    crossmatch(&app, &csrf, pt, "b_positive", &unit).await;
    let (status, body) = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        issue_body(pt, &unit, a, other),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "discrepancy: {body}");
    assert_eq!(
        audited(&app, "blood_bank.group_discrepancy", &unit).await,
        1
    );
}

#[tokio::test]
async fn apheresis_needs_a_platelet_count_and_respects_the_weekly_cap() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let d = donor(&app, &csrf, "b_positive", "male").await;
    let path = format!("/api/blood-bank/donors/{d}/donations");
    let pheresis = |platelets: Option<f64>| {
        json!({ "bag_number": format!("BBS-APH-{}", tag()), "donation_type": "apheresis_platelets",
                "volume_ml": 250, "weight_kg": 65.0, "hemoglobin_g_dl": 13.5, "systolic_bp": 120, "diastolic_bp": 80, "pulse": 72,
                "platelet_count": platelets })
    };
    let (app_ref, csrf_ref, path_ref) = (&app, csrf.as_str(), path.as_str());
    let post = move |body: Value| {
        call(
            app_ref,
            &app_ref.client,
            csrf_ref,
            Method::POST,
            path_ref,
            body,
        )
    };
    assert_eq!(
        post(pheresis(None)).await.0,
        StatusCode::CONFLICT,
        "no count"
    );
    assert_eq!(
        post(pheresis(Some(140.0))).await.0,
        StatusCode::CONFLICT,
        "140"
    );
    assert_eq!(audited(&app, "blood_bank.donation_refused", &d).await, 2);

    // Two apheresis donations already this week (older than 48 h): the third is refused.
    let donor_id: Uuid = d.parse().expect("uuid");
    for days in [3, 5] {
        sqlx::query(
            "INSERT INTO blood_donations (tenant_id, donor_id, bag_number, donation_type, \
               volume_ml, donated_at) \
             SELECT tenant_id, id, $2, 'apheresis_platelets', 250, now() - make_interval(days => $3) \
               FROM blood_donors WHERE id = $1",
        )
        .bind(donor_id)
        .bind(format!("BBS-OLD-{}", tag()))
        .bind(days)
        .execute(&app.db)
        .await
        .expect("prior apheresis");
    }
    assert_eq!(
        post(pheresis(Some(220.0))).await.0,
        StatusCode::CONFLICT,
        "third this week"
    );
}

/// Regression for #5983: non-test updates (start testing, unit tie) never reset `tested_at`.
#[tokio::test]
async fn crossmatch_unit_tie_does_not_restart_the_72_hour_clock() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin) = admin_tenant(&app).await;
    let (a, other) = two_verifiers(&app, admin).await;
    let (pt, _) = patient(&app, tenant, "o_positive").await;
    let unit = cleared_unit(&app, &csrf, "o_positive", "prbc").await;
    let post = |u, v| ok(&app, &csrf, Method::POST, u, v);
    let xm = post(
        "/api/blood-bank/crossmatch",
        json!({ "patient_id": pt, "blood_group": "o_positive" }),
    )
    .await;
    let xm_id = xm["id"].as_str().expect("xm id");
    let p = format!("/api/blood-bank/crossmatch/{xm_id}");
    let put = |v| ok(&app, &csrf, Method::PUT, &p, v);

    assert!(put(json!({ "status": "testing" })).await["tested_at"].is_null());
    assert!(
        put(json!({ "status": "compatible", "result": "compatible" })).await["tested_at"]
            .is_string()
    );
    let stale: chrono::DateTime<chrono::Utc> = sqlx::query_scalar(
        "UPDATE crossmatch_requests SET tested_at = now() - interval '73 hours' WHERE id = $1::uuid RETURNING tested_at",
    ).bind(xm_id).fetch_one(&app.db).await.expect("backdate");
    let tied = put(json!({ "component_id": unit })).await;
    let after: chrono::DateTime<chrono::Utc> =
        serde_json::from_value(tied["tested_at"].clone()).expect("ts");
    assert_eq!(after, stale);
    assert_eq!(
        put(json!({ "status": "compatible" })).await["tested_at"],
        tied["tested_at"]
    );
    let req = call(
        &app,
        &app.client,
        &csrf,
        Method::POST,
        "/api/blood-bank/transfusions",
        issue_body(pt, &unit, a, other),
    );
    assert_eq!(req.await.0, StatusCode::CONFLICT);
}

/// Regression for #5984: rescheduling re-checks blood_arranged and keeps date synced with start.
#[tokio::test]
async fn rescheduling_ot_booking_clears_expired_blood_arranged_and_syncs_date() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin) = admin_tenant(&app).await;
    let (pt, _) = patient(&app, tenant, "o_positive").await;
    let unit = cleared_unit(&app, &csrf, "o_positive", "prbc").await;
    crossmatch(&app, &csrf, pt, "o_positive", &unit).await;
    let t = tag();
    let room: Uuid = sqlx::query_scalar(
        "INSERT INTO ot_rooms (tenant_id, name, code) VALUES ($1, 'OT-' || $2, 'R' || $2) RETURNING id",
    ).bind(tenant).bind(&t).fetch_one(&app.db).await.expect("room");
    let booking: Uuid = sqlx::query_scalar(
        "INSERT INTO ot_bookings (tenant_id, patient_id, ot_room_id, primary_surgeon_id, \
         scheduled_date, scheduled_start, scheduled_end, procedure_name) \
         VALUES ($1, $2, $3, $4, current_date, now() + interval '2 hours', now() + interval '4 hours', 'Colectomy') RETURNING id",
    ).bind(tenant).bind(pt).bind(room).bind(admin).fetch_one(&app.db).await.expect("booking");
    let p = format!("/api/ot/bookings/{booking}");
    let put = |v| ok(&app, &csrf, Method::PUT, &p, v);
    let move_to = |h| {
        let s = chrono::Utc::now() + chrono::Duration::hours(h);
        (
            s,
            json!({ "scheduled_start": s, "scheduled_end": s + chrono::Duration::hours(2) }),
        )
    };

    assert_eq!(
        put(json!({ "blood_arranged": true })).await["blood_arranged"],
        true
    );
    let d = (chrono::Utc::now() + chrono::Duration::days(5)).date_naive();
    let bad = call(
        &app,
        &app.client,
        &csrf,
        Method::PUT,
        &p,
        json!({ "scheduled_date": d }),
    );
    assert_eq!(bad.await.0, StatusCode::BAD_REQUEST);
    assert_eq!(put(move_to(24).1).await["blood_arranged"], true);
    let (late_start, late_body) = move_to(96);
    let late = put(late_body).await;
    assert_eq!(late["blood_arranged"], false);
    assert!(
        late["notes"]
            .as_str()
            .unwrap_or_default()
            .contains("Blood arranged cleared")
    );
    let exp_date: chrono::NaiveDate = sqlx::query_scalar(
        "SELECT (timezone(COALESCE((SELECT timezone FROM tenants WHERE id = $1), 'UTC'), $2))::date",
    ).bind(tenant).bind(late_start).fetch_one(&app.db).await.expect("local date");
    assert_eq!(late["scheduled_date"], exp_date.to_string());
    assert_eq!(
        audited(&app, "ot.blood_arranged.cleared", &booking.to_string()).await,
        1
    );
}

/// Create a blood return request and return its inspection endpoint path.
async fn mk_ret(app: &common::TestApp, csrf: &str, unit: &str, mins: i32) -> String {
    let b = json!({"component_id": unit, "time_out_minutes": mins});
    let r = ok(app, csrf, Method::POST, "/api/blood-bank/returns", b).await;
    format!("/api/blood-bank/returns/{}", r["id"].as_str().expect("id"))
}

/// Send a PUT as `staff` and return its HTTP status code.
async fn put_s(app: &common::TestApp, s: &common::Staff, p: &str, b: Value) -> StatusCode {
    call(app, &s.client, &s.csrf, Method::PUT, p, b).await.0
}

/// Send an admin request and return its HTTP status code.
async fn adm_s(app: &common::TestApp, csrf: &str, m: Method, p: &str, b: Value) -> StatusCode {
    call(app, &app.client, csrf, m, p, b).await.0
}

/// Regression for BB-1..BB-4: return restock, single bag hang, terminal crossmatch, clinical verifiers.
#[tokio::test]
async fn bb_p0_return_bedside_crossmatch_and_verifier_safety() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin) = admin_tenant(&app).await;
    let (doc, nurse) = two_verifiers(&app, admin).await;
    let clerk = staff_user(&app, admin, "billing_clerk").await;
    let dead = staff_user(&app, admin, "doctor").await;
    let db = &app.db;
    let q = sqlx::query("UPDATE users SET is_active=false WHERE id=$1").bind(dead);
    let _ = q.execute(db).await;
    let (pt, uhid) = patient(&app, tenant, "o_positive").await;
    let tb = common::provision_staff(&app, &csrf, "blood_bank_tech", &[]).await;
    let tc = common::provision_staff(&app, &csrf, "blood_bank_tech", &[]).await;
    let (ct, post, put) = (csrf.as_str(), Method::POST, Method::PUT);
    let (ok_s, bad) = (StatusCode::OK, StatusCode::BAD_REQUEST);
    let (forb, conf) = (StatusCode::FORBIDDEN, StatusCode::CONFLICT);

    // BB-3: incompatible crossmatch is terminal and cannot flip back to compatible or testing.
    let u1 = cleared_unit(&app, ct, "o_positive", "prbc").await;
    let xb = json!({"patient_id": pt, "blood_group": "o_positive"});
    let xm = ok(&app, ct, post.clone(), "/api/blood-bank/crossmatch", xb).await;
    let xp = format!(
        "/api/blood-bank/crossmatch/{}",
        xm["id"].as_str().unwrap_or("")
    );
    let inc = json!({"status": "incompatible"});
    ok(&app, ct, put.clone(), &xp, inc).await;
    let flip = json!({"status": "compatible", "component_id": u1});
    assert_eq!(adm_s(&app, ct, put.clone(), &xp, flip).await, conf);
    let tst = json!({"status": "testing"});
    assert_eq!(adm_s(&app, ct, put.clone(), &xp, tst).await, conf);

    // BB-4: blood-bank issue rejects fabricated, self, inactive, and non-clinical verifiers.
    crossmatch(&app, ct, pt, "o_positive", &u1).await;
    let tf = "/api/blood-bank/transfusions";
    let bads = [
        (Uuid::new_v4(), Uuid::new_v4()),
        (doc, doc),
        (doc, dead),
        (doc, clerk),
    ];
    for (a, b) in bads {
        let body = issue_body(pt, &u1, a, b);
        assert_eq!(adm_s(&app, ct, post.clone(), tf, body).await, bad);
    }
    ok(&app, ct, post.clone(), tf, issue_body(pt, &u1, doc, nurse)).await;

    // BB-1: block self-approval, transfused/warm/bad-temp/expired restock, and replay; allow clean restock.
    let acc = json!({"status": "accepted", "temperature_acceptable": true});
    let p1 = mk_ret(&app, ct, &u1, 10).await;
    assert_eq!(adm_s(&app, ct, put.clone(), &p1, acc.clone()).await, forb);
    assert_eq!(put_s(&app, &tb, &p1, acc.clone()).await, conf);
    let u2 = cleared_unit(&app, ct, "o_positive", "prbc").await;
    let iq = "UPDATE blood_components SET status='issued',issued_to_patient=$2,issued_by=$3 WHERE id=$1::uuid";
    let q = sqlx::query(iq).bind(&u2).bind(pt).bind(tb.user_id);
    let _ = q.execute(db).await;
    let pw = mk_ret(&app, ct, &u2, 45).await;
    assert_eq!(put_s(&app, &tc, &pw, acc.clone()).await, conf);
    let p2 = mk_ret(&app, ct, &u2, 15).await;
    let bad_t = json!({"status": "accepted", "temperature_acceptable": false});
    assert_eq!(put_s(&app, &tc, &p2, bad_t).await, conf);
    assert_eq!(put_s(&app, &tb, &p2, acc.clone()).await, forb);
    let eq =
        "UPDATE blood_components SET expiry_at=now()+make_interval(hours=>$2) WHERE id=$1::uuid";
    let _ = sqlx::query(eq).bind(&u2).bind(-1_i32).execute(db).await;
    assert_eq!(put_s(&app, &tc, &p2, acc.clone()).await, conf);
    let _ = sqlx::query(eq).bind(&u2).bind(240_i32).execute(db).await;
    assert_eq!(put_s(&app, &tc, &p2, acc.clone()).await, ok_s);
    let sq = "SELECT status::text, issued_to_patient FROM blood_components WHERE id=$1::uuid";
    let r: (String, Option<Uuid>) = sqlx::query_as(sq).bind(&u2).fetch_one(db).await.expect("r");
    assert_eq!((r.0.as_str(), r.1), ("available", None));
    assert_eq!(put_s(&app, &tc, &p2, acc).await, conf);

    // BB-2 & BB-4: bedside hang rejects bad verifiers and hanging the same bag twice.
    let aq = "WITH e AS (INSERT INTO encounters (tenant_id,patient_id,encounter_type) VALUES ($1,$2,'ipd') RETURNING id) INSERT INTO admissions (tenant_id,encounter_id,patient_id,admitting_doctor) SELECT $1,id,$2,$3 FROM e RETURNING id";
    let q = sqlx::query_scalar::<_, Uuid>(aq)
        .bind(tenant)
        .bind(pt)
        .bind(doc);
    let adm = q.fetch_one(db).await.expect("a");
    let bq = "SELECT bag_number FROM blood_components WHERE id=$1::uuid";
    let bag: String = sqlx::query_scalar(bq)
        .bind(&u1)
        .fetch_one(db)
        .await
        .expect("b");
    let exp = (chrono::Utc::now() + chrono::Duration::days(15)).date_naive();
    let hang = |b: &str, v: Uuid| json!({"product_type":"prbc","bag_number":b,"blood_group":"O+","volume_ml":250,"expiry_date":exp.to_string(),"crossmatch_compatible":true,"consent_on_file":true,"product_verified_by_id":v,"wristband_uhid":uhid});
    let bp = format!("/api/ipd/admissions/{adm}/transfusions");
    for v in [Uuid::new_v4(), clerk, dead, admin] {
        assert_eq!(adm_s(&app, ct, post.clone(), &bp, hang(&bag, v)).await, bad);
    }
    let first = ok(&app, ct, post.clone(), &bp, hang(&bag, nurse)).await;
    let dup = hang(&format!(" {} ", bag.to_lowercase()), doc);
    assert_eq!(adm_s(&app, ct, post.clone(), &bp, dup).await, conf);
    let tid = first["id"].as_str().unwrap_or("");
    let cp = format!("/api/ipd/transfusions/{tid}/complete");
    ok(&app, ct, put, &cp, json!({"total_volume_infused_ml": 250})).await;
    assert_eq!(adm_s(&app, ct, post, &bp, hang(&bag, doc)).await, conf);
}

/// Regression for #5982: explicit `crossmatch_id` must match patient, unit, compatible status,
/// and 72-hour window, and unit linking must match the crossmatch's component type.
#[tokio::test]
async fn explicit_crossmatch_id_is_validated_for_patient_unit_status_and_age() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, admin) = admin_tenant(&app).await;
    let (a, b) = two_verifiers(&app, admin).await;
    let (pt1, _) = patient(&app, tenant, "o_positive").await;
    let (pt2, _) = patient(&app, tenant, "o_positive").await;
    let u1 = cleared_unit(&app, &csrf, "o_positive", "prbc").await;
    let u2 = cleared_unit(&app, &csrf, "o_positive", "prbc").await;
    let ffp = cleared_unit(&app, &csrf, "o_positive", "ffp").await;
    let tf = "/api/blood-bank/transfusions";
    let issue = |pt, u: &str, xm: &str| {
        let mut body = issue_body(pt, u, a, b);
        body["crossmatch_id"] = json!(xm);
        adm_s(&app, &csrf, Method::POST, tf, body)
    };
    let xm_req =
        json!({ "patient_id": pt1, "blood_group": "o_positive", "component_type": "prbc" });
    let xm = ok(
        &app,
        &csrf,
        Method::POST,
        "/api/blood-bank/crossmatch",
        xm_req,
    )
    .await;
    let xm_id = xm["id"].as_str().expect("xm id");
    let xm_path = format!("/api/blood-bank/crossmatch/{xm_id}");
    // Mismatched component_type (FFP bag on PRBC crossmatch) is refused.
    let bad_type = json!({ "status": "compatible", "result": "compatible", "component_id": ffp });
    assert_eq!(
        adm_s(&app, &csrf, Method::PUT, &xm_path, bad_type).await,
        StatusCode::CONFLICT
    );
    // Compatible crossmatch with no linked unit cannot be used by explicit crossmatch_id.
    ok(
        &app,
        &csrf,
        Method::PUT,
        &xm_path,
        json!({ "status": "compatible", "result": "compatible" }),
    )
    .await;
    assert_eq!(issue(pt1, &u1, xm_id).await, StatusCode::CONFLICT);
    // Link u2: explicit crossmatch_id still refuses u1 and refuses pt2.
    ok(
        &app,
        &csrf,
        Method::PUT,
        &xm_path,
        json!({ "component_id": u2 }),
    )
    .await;
    assert_eq!(issue(pt1, &u1, xm_id).await, StatusCode::CONFLICT);
    assert_eq!(issue(pt2, &u2, xm_id).await, StatusCode::CONFLICT);
    // Backdated (>72h) explicit crossmatch_id is refused even for matching patient & unit.
    let _ = sqlx::query("UPDATE crossmatch_requests SET tested_at = now() - interval '73 hours' WHERE id = $1::uuid")
        .bind(xm_id).execute(&app.db).await.expect("backdate");
    assert_eq!(issue(pt1, &u2, xm_id).await, StatusCode::CONFLICT);
    assert!(audited(&app, "blood_bank.issue_refused", &u2).await >= 1);
    // Fresh (<72h) matching patient + unit explicit crossmatch_id succeeds.
    let _ = sqlx::query("UPDATE crossmatch_requests SET tested_at = now() WHERE id = $1::uuid")
        .bind(xm_id)
        .execute(&app.db)
        .await
        .expect("refresh");
    assert_eq!(issue(pt1, &u2, xm_id).await, StatusCode::OK);
}
