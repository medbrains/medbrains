//! "No known allergies" picked at registration reaches the record, so the
//! safety strip says so (hospital 2 go-live, S1): it was kept only in
//! `attributes` and `patients.no_known_allergies` stayed NULL.

use crate::common;

use serde_json::{Value, json};
use uuid::Uuid;

/// Register a patient with this allergy answer, as the web form sends it, and
/// return the patient's id.
async fn register(app: &common::TestApp, csrf: &str, status: &str) -> String {
    let patient: Value = app
        .client
        .post(app.url("/api/patients"))
        .header("x-csrf-token", csrf)
        .json(&json!({
            "first_name": "Asha", "last_name": "Allergy", "gender": "female",
            "date_of_birth": "1990-01-01",
            "phone": format!("9{:09}", Uuid::new_v4().as_u128() % 1_000_000_000),
            "attributes": {
                "allergy_status": status,
                "no_known_allergies": status == "no_known_allergies",
                "known_allergies": (status == "known_allergies").then_some("Penicillin"),
            },
        }))
        .send()
        .await
        .expect("register")
        .json()
        .await
        .expect("json");
    patient["id"].as_str().expect("id").to_owned()
}

/// The patient's `no_known_allergies` column.
async fn column(app: &common::TestApp, id: &str) -> Option<bool> {
    sqlx::query_scalar("SELECT no_known_allergies FROM patients WHERE id = $1::uuid")
        .bind(id)
        .fetch_one(&app.db)
        .await
        .expect("patient")
}

#[tokio::test]
async fn no_known_allergies_at_registration_shows_on_the_safety_strip() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let id = register(&app, &csrf, "no_known_allergies").await;
    assert_eq!(column(&app, &id).await, Some(true));
    let context: Value = app
        .get(&app.client, &format!("/api/patients/{id}/context"))
        .await
        .json()
        .await
        .expect("context");
    assert_eq!(context["no_known_allergies"], true, "the strip's source");
}

#[tokio::test]
async fn known_allergies_is_no_and_not_asked_stays_unknown() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let known = register(&app, &csrf, "known_allergies").await;
    assert_eq!(column(&app, &known).await, Some(false));
    let unasked = register(&app, &csrf, "not_asked_yet").await;
    assert_eq!(
        column(&app, &unasked).await,
        None,
        "not asked is not 'none'"
    );
}
