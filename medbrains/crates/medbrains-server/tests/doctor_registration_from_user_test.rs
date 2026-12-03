//! The registration number and qualification typed on "Create doctor user"
//! reach the doctor's profile (hospital 2 go-live, B4): migration 1215 made
//! the profile with neither, and the page had no way to carry them across.

use crate::common;

use reqwest::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

/// The doctor's profile as the Doctors page lists it.
async fn profile(app: &common::TestApp, name: &str) -> Value {
    let list: Value = app
        .get(
            &app.client,
            &format!("/api/admin/doctors?search={name}&limit=5"),
        )
        .await
        .json()
        .await
        .expect("doctors");
    list.as_array()
        .and_then(|rows| rows.iter().find(|row| row["display_name"] == name))
        .cloned()
        .expect("the new doctor's profile")
}

#[tokio::test]
async fn a_new_doctor_users_registration_lands_on_the_profile() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let tag = &Uuid::new_v4().simple().to_string()[..10];
    let name = format!("Dr Reg {tag}");
    let created = app
        .client
        .post(app.url("/api/setup/users"))
        .header("x-csrf-token", &csrf)
        .json(&json!({
            "username": format!("dr_{tag}"), "email": format!("dr_{tag}@example.test"),
            "password": format!("Dr#Key{tag}Aa9"), "full_name": name, "role": "doctor",
            "medical_registration_number": "TN-54321", "qualification": "MBBS, MD",
        }))
        .send()
        .await
        .expect("user");
    assert_eq!(created.status(), StatusCode::OK);

    let row = profile(&app, &name).await;
    assert_eq!(row["mci_number"], "TN-54321");
    assert_eq!(row["qualification_string"], "MBBS, MD");

    // A number corrected on the Doctors page is never overwritten.
    sqlx::query("UPDATE doctor_profiles SET mci_number = 'TN-FIXED' WHERE display_name = $1")
        .bind(&name)
        .execute(&app.db)
        .await
        .expect("correct");
    sqlx::query("UPDATE users SET medical_registration_number = 'TN-OTHER' WHERE full_name = $1")
        .bind(&name)
        .execute(&app.db)
        .await
        .expect("retype");
    assert_eq!(profile(&app, &name).await["mci_number"], "TN-FIXED");
}
