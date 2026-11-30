//! The order basket places its orders through the departments the server
//! registers, with the fields it always sent.

use crate::common;

use reqwest::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

/// POSTs `body` to `path` as `client`; returns status and JSON body.
async fn post(
    app: &common::TestApp,
    client: &reqwest::Client,
    csrf: &str,
    path: &str,
    body: &Value,
) -> (StatusCode, Value) {
    let resp = client
        .post(app.url(path))
        .header("x-csrf-token", csrf)
        .json(body)
        .send()
        .await
        .expect("request");
    let status = resp.status();
    (status, resp.json().await.unwrap_or(Value::Null))
}

/// A patient with an OPD encounter in `tenant`, written straight.
async fn patient_and_visit(app: &common::TestApp, tenant: Uuid) -> (Uuid, Uuid) {
    let tag = &Uuid::new_v4().simple().to_string()[..8];
    sqlx::query_as(
        "WITH p AS (INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
                    VALUES ($1, $2, 'Basket', 'Route', 'female', $3) RETURNING id) \
         INSERT INTO encounters (tenant_id, patient_id, encounter_type) \
         SELECT $1, p.id, 'opd' FROM p RETURNING patient_id, id",
    )
    .bind(tenant)
    .bind(format!("UH-OBD-{tag}"))
    .bind(format!("7{}", &Uuid::new_v4().as_u128().to_string()[..9]))
    .fetch_one(&app.db)
    .await
    .expect("patient and visit")
}

/// A lab test in `tenant`'s catalogue.
async fn lab_test(app: &common::TestApp, tenant: Uuid) -> Uuid {
    sqlx::query_scalar(
        "INSERT INTO lab_test_catalog (tenant_id, code, name) VALUES ($1, $2, 'CBC') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("OBD{}", &Uuid::new_v4().simple().to_string()[..8]))
    .fetch_one(&app.db)
    .await
    .expect("lab test")
}

#[tokio::test]
async fn a_lab_order_lands_with_the_fields_the_basket_sent() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let (patient, encounter) = patient_and_visit(&app, tenant).await;
    let test = lab_test(&app, tenant).await;

    let body = json!({
        "encounter_id": encounter, "patient_id": patient,
        "items": [
            { "kind": "lab", "test_id": test, "priority": "routine", "indication": "fever" }
        ]
    });
    let (status, signed) = post(&app, &app.client, &csrf, "/api/orders/basket/sign", &body).await;
    assert_eq!(status, StatusCode::OK, "{signed}");
    assert_eq!(signed["created"][0]["order_type"], "lab");
    let id = |i: usize| {
        signed["created"][i]["order_id"]
            .as_str()
            .and_then(|s| s.parse::<Uuid>().ok())
    };

    let lab: (Uuid, Uuid, Uuid, Option<String>) = sqlx::query_as(
        "SELECT encounter_id, patient_id, test_id, notes FROM lab_orders WHERE id = $1",
    )
    .bind(id(0))
    .fetch_one(&app.db)
    .await
    .expect("lab order");
    assert_eq!(lab, (encounter, patient, test, Some("fever".to_owned())));
}

#[tokio::test]
async fn radiology_and_diet_orders_land_with_the_fields_the_basket_sent() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("tenant");
    let (patient, encounter) = patient_and_visit(&app, tenant).await;
    let modality: Uuid = sqlx::query_scalar(
        "INSERT INTO radiology_modalities (tenant_id, code, name) VALUES ($1, $2, 'X-ray') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("OB{}", &Uuid::new_v4().simple().to_string()[..6]))
    .fetch_one(&app.db)
    .await
    .expect("modality");
    let body = json!({
        "encounter_id": encounter, "patient_id": patient,
        "items": [
            { "kind": "radiology", "modality_id": modality, "body_part": "chest",
              "clinical_indication": "cough" },
            { "kind": "diet", "diet_type": "diabetic", "special_instructions": "no sugar" }
        ]
    });
    let (status, signed) = post(&app, &app.client, &csrf, "/api/orders/basket/sign", &body).await;
    assert_eq!(status, StatusCode::OK, "{signed}");
    assert_eq!(signed["created"][0]["order_type"], "radiology");
    assert_eq!(signed["created"][1]["order_type"], "diet");
    let id = |i: usize| {
        signed["created"][i]["order_id"]
            .as_str()
            .and_then(|s| s.parse::<Uuid>().ok())
    };

    let rad: (Option<Uuid>, Uuid, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT encounter_id, modality_id, body_part, clinical_indication \
           FROM radiology_orders WHERE id = $1",
    )
    .bind(id(0))
    .fetch_one(&app.db)
    .await
    .expect("radiology order");
    let chest = (Some("chest".to_owned()), Some("cough".to_owned()));
    assert_eq!(rad, (Some(encounter), modality, chest.0, chest.1));
    let diet: (Option<Uuid>, String, Option<String>) = sqlx::query_as(
        "SELECT admission_id, diet_type::text, special_instructions FROM diet_orders WHERE id = $1",
    )
    .bind(id(1))
    .fetch_one(&app.db)
    .await
    .expect("diet order");
    assert_eq!(
        diet,
        (
            Some(encounter),
            "diabetic".to_owned(),
            Some("no sugar".to_owned())
        )
    );
}
