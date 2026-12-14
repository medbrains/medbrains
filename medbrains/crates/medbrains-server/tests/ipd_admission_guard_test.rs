use crate::common;

use reqwest::StatusCode;

/// The IPD double-admission guard (#4462): a patient can physically occupy only
/// one bed, so a patient with an active admission must not be admitted again —
/// otherwise bed census, billing, and order routing fork across duplicate
/// records. The first admission must succeed; the second must be refused 409.
#[tokio::test]
async fn double_admission_is_rejected() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;

    // A department to admit into (any active one).
    let depts: serde_json::Value = app
        .get(&app.client, "/api/setup/departments")
        .await
        .json()
        .await
        .expect("departments json");
    let department_id = depts
        .as_array()
        .and_then(|a| a.first())
        .and_then(|d| d.get("id"))
        .and_then(serde_json::Value::as_str)
        .expect("at least one department seeded")
        .to_owned();

    // A fresh patient — guaranteed to have no prior admission.
    let patient: serde_json::Value = app
        .client
        .post(app.url("/api/patients"))
        .header("x-csrf-token", &csrf)
        .json(&serde_json::json!({
            "first_name": "Guard",
            "last_name": "DoubleAdmit",
            "gender": "male",
            "date_of_birth": "1985-06-15",
            "phone": "9990000042",
        }))
        .send()
        .await
        .expect("create patient")
        .json()
        .await
        .expect("patient json");
    let patient_id = patient
        .get("id")
        .and_then(serde_json::Value::as_str)
        .expect("patient id")
        .to_owned();

    let doctor = common::provision_staff(&app, &csrf, "doctor", &[]).await;
    let admit_body = serde_json::json!({
        "patient_id": patient_id,
        "department_id": department_id,
        "doctor_id": doctor.user_id,
    });

    // First admission: the happy path succeeds.
    let first = app
        .client
        .post(app.url("/api/ipd/admissions"))
        .header("x-csrf-token", &csrf)
        .json(&admit_body)
        .send()
        .await
        .expect("first admit request");
    assert!(
        first.status().is_success(),
        "first admission should succeed, got {}",
        first.status()
    );

    // Second admission of the same patient: the guard refuses it with 409.
    let second = app
        .client
        .post(app.url("/api/ipd/admissions"))
        .header("x-csrf-token", &csrf)
        .json(&admit_body)
        .send()
        .await
        .expect("second admit request");
    assert_eq!(
        second.status(),
        StatusCode::CONFLICT,
        "a second active admission for the same patient must be rejected"
    );

    let body: serde_json::Value = second.json().await.expect("conflict json");
    let msg = serde_json::to_string(&body)
        .unwrap_or_default()
        .to_lowercase();
    assert!(
        msg.contains("active admission") || msg.contains("already"),
        "the 409 body should explain the existing active admission: {body}"
    );
}

/// Given an admin keying an admission, When no admitting doctor is named,
/// Then it is refused rather than recorded under the admin; And a nurse is not
/// accepted as the doctor; And `admitting_doctor_id` names the doctor too.
#[tokio::test]
async fn an_admission_records_a_real_admitting_doctor() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let doctor = common::provision_staff(&app, &csrf, "doctor", &[]).await;
    let nurse = common::provision_staff(&app, &csrf, "nurse", &[]).await;
    let depts: serde_json::Value = app
        .get(&app.client, "/api/setup/departments")
        .await
        .json()
        .await
        .expect("departments");
    let department_id = depts[0]["id"].clone();
    let patient: serde_json::Value = app
        .client
        .post(app.url("/api/patients"))
        .header("x-csrf-token", &csrf)
        .json(&serde_json::json!({ "first_name": "Guard", "last_name": "Doctor", "gender": "female", "date_of_birth": "1979-02-02", "phone": "9990000043" }))
        .send()
        .await
        .expect("patient")
        .json()
        .await
        .expect("patient json");
    let admit = |doctor_field: Option<(&str, uuid::Uuid)>| {
        let mut body =
            serde_json::json!({ "patient_id": patient["id"], "department_id": department_id });
        if let Some((key, id)) = doctor_field {
            body[key] = serde_json::json!(id);
        }
        app.client
            .post(app.url("/api/ipd/admissions"))
            .header("x-csrf-token", &csrf)
            .json(&body)
            .send()
    };

    assert_eq!(
        admit(None).await.expect("no doctor").status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        admit(Some(("doctor_id", nurse.user_id)))
            .await
            .expect("nurse")
            .status(),
        StatusCode::BAD_REQUEST
    );
    let resp = admit(Some(("admitting_doctor_id", doctor.user_id)))
        .await
        .expect("doctor");
    assert_eq!(resp.status(), StatusCode::OK);
    let created: serde_json::Value = resp.json().await.expect("admission json");
    assert_eq!(
        created["admission"]["admitting_doctor"],
        doctor.user_id.to_string()
    );
}

/// Given an injected failure during `relation_tuples` grant insertion, When an IPD
/// admission is submitted, Then the entire admission transaction rolls back (zero
/// admission rows committed, no half-made admission), and once the failure clears a
/// retry succeeds cleanly with all care-team tuples written atomically (#5539).
#[tokio::test]
async fn failed_care_team_grant_rolls_back_admission_atomically() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;

    let depts: serde_json::Value = app
        .get(&app.client, "/api/setup/departments")
        .await
        .json()
        .await
        .expect("departments json");
    let department_id = depts[0]["id"].as_str().expect("department id").to_owned();

    let patient: serde_json::Value = app
        .client
        .post(app.url("/api/patients"))
        .header("x-csrf-token", &csrf)
        .json(&serde_json::json!({
            "first_name": "Atomic",
            "last_name": "GrantTest",
            "gender": "female",
            "date_of_birth": "1991-02-20",
            "phone": "9990005539",
        }))
        .send()
        .await
        .expect("create patient")
        .json()
        .await
        .expect("patient json");
    let patient_id =
        uuid::Uuid::parse_str(patient["id"].as_str().expect("patient id")).expect("patient uuid");
    let doctor = common::provision_staff(&app, &csrf, "doctor", &[]).await;

    // Inject a failure when writing the admission attending tuple inside the tx.
    sqlx::raw_sql(
        "CREATE OR REPLACE FUNCTION zz_fail_admission_grant() RETURNS trigger \
         LANGUAGE plpgsql AS $$ BEGIN \
             IF NEW.object_type = 'admission' AND NEW.relation = 'attending_physician' THEN \
                 RAISE EXCEPTION 'injected admission grant failure'; \
             END IF; \
             RETURN NEW; \
         END; $$; \
         CREATE TRIGGER zz_fail_admission_grant_trg \
         BEFORE INSERT ON relation_tuples \
         FOR EACH ROW EXECUTE FUNCTION zz_fail_admission_grant();",
    )
    .execute(&app.db)
    .await
    .expect("install failure trigger");

    let admit_body = serde_json::json!({
        "patient_id": patient_id,
        "department_id": department_id,
        "doctor_id": doctor.user_id,
    });
    let failed = app
        .client
        .post(app.url("/api/ipd/admissions"))
        .header("x-csrf-token", &csrf)
        .json(&admit_body)
        .send()
        .await
        .expect("failed admit request");
    assert_eq!(failed.status(), StatusCode::INTERNAL_SERVER_ERROR);

    let committed_admissions: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM admissions WHERE patient_id = $1")
            .bind(patient_id)
            .fetch_one(&app.db)
            .await
            .expect("count admissions");
    assert_eq!(
        committed_admissions, 0,
        "failed grant must roll back the admission row atomically"
    );

    // Clear the injected failure and verify a retry succeeds with care-team tuples.
    sqlx::raw_sql(
        "DROP TRIGGER zz_fail_admission_grant_trg ON relation_tuples; \
         DROP FUNCTION zz_fail_admission_grant();",
    )
    .execute(&app.db)
    .await
    .expect("remove failure trigger");

    let retry = app
        .client
        .post(app.url("/api/ipd/admissions"))
        .header("x-csrf-token", &csrf)
        .json(&admit_body)
        .send()
        .await
        .expect("retry admit request");
    assert!(
        retry.status().is_success(),
        "retry should succeed after fault clears, got {}",
        retry.status()
    );
    let created: serde_json::Value = retry.json().await.expect("admission json");
    let admission_id =
        uuid::Uuid::parse_str(created["admission"]["id"].as_str().expect("admission id"))
            .expect("admission uuid");
    let tuples: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM relation_tuples \
          WHERE object_type = 'admission' AND object_id = $1 \
            AND relation = 'attending_physician' AND subject_id = $2",
    )
    .bind(admission_id)
    .bind(doctor.user_id.to_string())
    .fetch_one(&app.db)
    .await
    .expect("count admission tuples");
    assert_eq!(
        tuples, 1,
        "attending_physician tuple committed with admission"
    );
}
