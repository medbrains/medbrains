//! Google Meet handler tests — `wiremock`, no live Google app.
//! Covers the refresh-token + create-space two-step error mapping.
#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)]

use async_trait::async_trait;
use medbrains_core::secrets::{SecretError, SecretResolver};
use medbrains_outbox::handler::{Handler, HandlerCtx, HandlerError};
use medbrains_outbox::handlers::google_meet::{GoogleMeetCreateHandler, space_result_json};
use serde_json::json;
use sqlx::postgres::PgPoolOptions;
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;
use wiremock::matchers::{body_json, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

#[derive(Debug)]
struct StaticSecrets {
    not_found: bool,
}

#[async_trait]
impl SecretResolver for StaticSecrets {
    async fn get(&self, key: &str) -> Result<String, SecretError> {
        if self.not_found {
            return Err(SecretError::NotFound(key.to_owned()));
        }
        Ok("GTEST".to_owned())
    }
}

fn make_ctx(not_found: bool) -> HandlerCtx {
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_millis(50))
        .connect_lazy("postgres://nope:nope@127.0.0.1:1/nope")
        .expect("lazy pool");
    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .expect("http client");
    HandlerCtx {
        pool,
        tenant_id: Uuid::new_v4(),
        event_id: Uuid::new_v4(),
        event_type: "meeting.google_meet.create".to_owned(),
        actor_user_id: None,
        attempts: 1,
        secret_resolver: Arc::new(StaticSecrets { not_found }),
        object_store: Arc::new(medbrains_core::object_store::LocalFsObjectStore::default_base()),
        http_client,
    }
}

fn payload() -> serde_json::Value {
    json!({ "consultation_id": Uuid::new_v4().to_string(), "topic": "Visit" })
}

fn handler(server: &MockServer) -> GoogleMeetCreateHandler {
    GoogleMeetCreateHandler::with_bases(server.uri(), format!("{}/token", server.uri()))
}

#[tokio::test]
async fn token_401_dlqs() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(401).set_body_string("invalid_grant"))
        .mount(&server)
        .await;
    let err = handler(&server)
        .handle(&make_ctx(false), &payload())
        .await
        .expect_err("expected Permanent for token 401");
    assert!(matches!(err, HandlerError::Permanent(_)), "got: {err:?}");
}

#[tokio::test]
async fn space_400_dlqs() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "access_token": "tok" })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/spaces"))
        .respond_with(ResponseTemplate::new(400).set_body_string("bad request"))
        .mount(&server)
        .await;
    let err = handler(&server)
        .handle(&make_ctx(false), &payload())
        .await
        .expect_err("expected Permanent for space 400");
    assert!(matches!(err, HandlerError::Permanent(_)), "got: {err:?}");
}

#[derive(Debug)]
struct PlatformFallbackSecrets;

#[async_trait]
impl SecretResolver for PlatformFallbackSecrets {
    async fn get(&self, key: &str) -> Result<String, SecretError> {
        if key.contains("/platform/") {
            Ok("PLATFORM-SECRET".to_owned())
        } else {
            Err(SecretError::NotFound(key.to_owned()))
        }
    }
}

/// Builds a `HandlerCtx` backed by a custom `SecretResolver`.
fn make_ctx_with_resolver(resolver: Arc<dyn SecretResolver>) -> HandlerCtx {
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_millis(50))
        .connect_lazy("postgres://nope:nope@127.0.0.1:1/nope")
        .expect("lazy pool");
    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .expect("http client");
    HandlerCtx {
        pool,
        tenant_id: Uuid::new_v4(),
        event_id: Uuid::new_v4(),
        event_type: "meeting.google_meet.create".to_owned(),
        actor_user_id: None,
        attempts: 1,
        secret_resolver: resolver,
        object_store: Arc::new(medbrains_core::object_store::LocalFsObjectStore::default_base()),
        http_client,
    }
}

#[tokio::test]
async fn space_requests_open_access_with_auto_transcription_and_platform_fallback() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "access_token": "tok" })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/spaces"))
        .and(body_json(json!({
            "config": {
                "accessType": "OPEN",
                "entryPointAccess": "ALL",
                "artifactConfig": {
                    "transcriptionConfig": {
                        "autoTranscriptionGeneration": "ON"
                    }
                }
            }
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "name": "spaces/abc123",
            "meetingUri": "https://meet.google.com/abc-defg-hij"
        })))
        .expect(1)
        .mount(&server)
        .await;

    // Lazy DB pool has no Postgres running, so reaching `db update:` proves both
    // the platform-secret fallback and auto-transcribed OPEN Meet space creation succeeded.
    let err = handler(&server)
        .handle(
            &make_ctx_with_resolver(Arc::new(PlatformFallbackSecrets)),
            &payload(),
        )
        .await
        .expect_err("expected db update error on lazy pool");
    assert!(
        matches!(err, HandlerError::Transient(ref msg) if msg.starts_with("db update:")),
        "expected db update transient error after Meet space creation, got: {err:?}"
    );
}

#[tokio::test]
async fn space_403_falls_back_without_artifact_config() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "access_token": "tok" })))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/spaces"))
        .and(body_json(json!({
            "config": {
                "accessType": "OPEN",
                "entryPointAccess": "ALL",
                "artifactConfig": {
                    "transcriptionConfig": {
                        "autoTranscriptionGeneration": "ON"
                    }
                }
            }
        })))
        .respond_with(ResponseTemplate::new(403).set_body_string("tier lacks transcription"))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/spaces"))
        .and(body_json(json!({
            "config": {
                "accessType": "OPEN",
                "entryPointAccess": "ALL"
            }
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "name": "spaces/fallback99",
            "meetingUri": "https://meet.google.com/xyz-uvwx-rst"
        })))
        .expect(1)
        .mount(&server)
        .await;

    let err = handler(&server)
        .handle(&make_ctx(false), &payload())
        .await
        .expect_err("expected db update error on lazy pool after fallback");
    assert!(
        matches!(err, HandlerError::Transient(ref msg) if msg.starts_with("db update:")),
        "expected db update transient error after fallback Meet space creation, got: {err:?}"
    );
}

#[tokio::test]
async fn missing_secret_is_transient() {
    let server = MockServer::start().await;
    let err = handler(&server)
        .handle(&make_ctx(true), &payload())
        .await
        .expect_err("expected Transient when secret missing");
    assert!(matches!(err, HandlerError::Transient(_)), "got: {err:?}");
}

#[test]
fn result_json_records_space_name() {
    let out = space_result_json(
        "https://meet.google.com/abc-defg-hij",
        Some("spaces/abc123"),
    );
    assert_eq!(out["status"], "created");
    assert_eq!(out["join_url"], "https://meet.google.com/abc-defg-hij");
    assert_eq!(out["space_name"], "spaces/abc123");
}
