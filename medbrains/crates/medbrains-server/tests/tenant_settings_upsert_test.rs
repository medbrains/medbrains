//! A setting that was deleted and is saved again is live again. The upsert
//! used to update the soft-deleted row's value and leave it deleted, so the
//! save "worked" and every reader that honours soft-delete still saw nothing.
//!
//! The AI settings card (`PUT /api/admin/ai-settings`) saves only what it sends:
//! - Given AI was turned off, When the admin saves only the model, Then it stays
//!   off and every other stored key (the API key's name) is kept.
//! - Given a provider this build does not offer, or an on-prem model address missing
//!   or off the hospital's network, When saved, Then 400; a local address is saved.
//! - Given a user without the settings permission, When they save, Then 403.

use crate::common::{self, TestApp};

use reqwest::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
async fn saving_a_deleted_setting_brings_it_back() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let key = format!("k_{}", Uuid::new_v4().simple());
    let put = |value: Value| {
        app.client
            .put(app.url("/api/setup/settings"))
            .header("x-csrf-token", &csrf)
            .json(&json!({ "category": "regression_test", "key": key, "value": value }))
            .send()
    };
    let read = || async {
        let rows: Value = app
            .client
            .get(app.url("/api/setup/settings?category=regression_test"))
            .send()
            .await
            .expect("get")
            .json()
            .await
            .expect("json");
        rows.as_array()
            .and_then(|r| r.iter().find(|row| row["key"] == key.as_str()).cloned())
    };

    assert!(
        put(json!("first"))
            .await
            .expect("put")
            .status()
            .is_success()
    );
    // The DELETE trigger turns this into a soft delete.
    sqlx::query("DELETE FROM tenant_settings WHERE category = 'regression_test' AND key = $1")
        .bind(&key)
        .execute(&app.db)
        .await
        .expect("delete");
    assert!(read().await.is_none(), "a deleted setting is not listed");

    assert!(
        put(json!("second"))
            .await
            .expect("put")
            .status()
            .is_success()
    );
    let row = read().await.expect("the saved setting is live again");
    assert_eq!(row["value"], "second");
    let deleted: bool = sqlx::query_scalar(
        "SELECT deleted_at IS NOT NULL FROM tenant_settings \
          WHERE category = 'regression_test' AND key = $1",
    )
    .bind(&key)
    .fetch_one(&app.db)
    .await
    .expect("row");
    assert!(!deleted);
}

/// The admin's hospital and its stored AI config, if any.
async fn stored_ai(app: &TestApp) -> (Uuid, Option<Value>) {
    let tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM users WHERE username = 'admin'")
        .fetch_one(&app.db)
        .await
        .expect("admin");
    let value = sqlx::query_scalar(
        "SELECT value FROM tenant_settings \
          WHERE tenant_id = $1 AND category = 'ai' AND key = 'config' AND deleted_at IS NULL",
    )
    .bind(tenant)
    .fetch_optional(&app.db)
    .await
    .expect("settings");
    (tenant, value)
}

/// Store `value` as the hospital's AI config, bringing a soft-deleted row back.
async fn store_ai(app: &TestApp, tenant: Uuid, value: &Value) {
    sqlx::query(
        "INSERT INTO tenant_settings (tenant_id, category, key, value) VALUES ($1, 'ai', 'config', $2) \
         ON CONFLICT (tenant_id, category, key) DO UPDATE \
         SET value = EXCLUDED.value, deleted_at = NULL, deleted_by = NULL, delete_reason = NULL",
    )
    .bind(tenant)
    .bind(value)
    .execute(&app.db)
    .await
    .expect("store ai config");
}

/// PUT the AI settings with `client`.
async fn save_ai(app: &TestApp, client: &reqwest::Client, csrf: &str, body: Value) -> StatusCode {
    client
        .put(app.url("/api/admin/ai-settings"))
        .header("x-csrf-token", csrf)
        .json(&body)
        .send()
        .await
        .expect("put")
        .status()
}

#[tokio::test]
async fn saving_the_ai_model_keeps_ai_off_and_every_other_key() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, previous) = stored_ai(&app).await;
    store_ai(
        &app,
        tenant,
        &json!({ "assistant_enabled": false, "api_key_secret": "main" }),
    )
    .await;

    let status = save_ai(
        &app,
        &app.client,
        &csrf,
        json!({ "model": "claude-haiku-5-5" }),
    )
    .await;
    let (_, after) = stored_ai(&app).await;
    store_ai(&app, tenant, &previous.unwrap_or_else(|| json!({}))).await;

    assert_eq!(status, StatusCode::OK);
    let after = after.expect("config");
    assert_eq!(after["assistant_enabled"], false, "{after}");
    assert_eq!(after["api_key_secret"], "main", "{after}");
    assert_eq!(after["model"], "claude-haiku-5-5", "{after}");
}

#[tokio::test]
async fn an_ai_provider_or_model_address_outside_the_rules_is_refused() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let (tenant, previous) = stored_ai(&app).await;
    let before = json!({ "model": "m" });
    store_ai(&app, tenant, &before).await;

    let mut refused = Vec::new();
    for body in [
        json!({ "provider": "openai" }),
        json!({ "provider": "ollama" }),
        json!({ "provider": "ollama", "ollama_url": "http://169.254.169.254" }),
        json!({ "provider": "ollama", "ollama_url": "https://models.example.com" }),
    ] {
        refused.push(save_ai(&app, &app.client, &csrf, body).await);
    }
    let (_, unchanged) = stored_ai(&app).await;
    let local = json!({ "provider": "ollama", "ollama_url": "http://10.0.0.7:11434" });
    let local_status = save_ai(&app, &app.client, &csrf, local).await;
    let saved: Value = app
        .get(&app.client, "/api/admin/ai-settings")
        .await
        .json()
        .await
        .expect("json");
    store_ai(&app, tenant, &previous.unwrap_or_else(|| json!({}))).await;

    assert!(
        refused.iter().all(|s| *s == StatusCode::BAD_REQUEST),
        "{refused:?}"
    );
    assert_eq!(unchanged, Some(before));
    assert_eq!(local_status, StatusCode::OK);
    assert_eq!(saved["effective_provider"], "ollama", "{saved}");
    assert_eq!(saved["provider_source"], "hospital", "{saved}");
}

#[tokio::test]
async fn saving_ai_settings_needs_the_settings_permission() {
    let app = common::spawn_app().await;
    let csrf = app.login_admin().await;
    let nurse = common::provision_staff(&app, &csrf, "nurse", &[]).await;
    let body = json!({ "assistant_enabled": true });
    let status = save_ai(&app, &nurse.client, &nurse.csrf, body).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
