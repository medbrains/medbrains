#![cfg(test)]
//! Unit tests for `etag_304` conditional caching and inbound request decompression.

use axum::{
    Json, Router,
    body::{Body, to_bytes},
    http::{
        Method, Request, StatusCode,
        header::{CONTENT_ENCODING, CONTENT_TYPE, ETAG, IF_NONE_MATCH, SET_COOKIE},
    },
    middleware,
    response::IntoResponse,
    routing::{get, post},
};
use serde_json::{Value, json};
use tower::ServiceExt as _;
use tower_http::decompression::RequestDecompressionLayer;

use super::{api_cors_expose_headers, etag_304};

type TestResult = Result<(), Box<dyn std::error::Error>>;

/// RFC 1952 gzip payload for `{"patient_count":42,"ward":"ICU-A"}`.
const GZIP_INGEST_FIXTURE: &[u8] = &[
    31, 139, 8, 0, 0, 0, 0, 0, 0, 255, 171, 86, 42, 72, 44, 201, 76, 205, 43, 137, 79, 206, 47,
    205, 43, 81, 178, 50, 49, 210, 81, 42, 79, 44, 74, 81, 178, 82, 242, 116, 14, 213, 117, 84,
    170, 5, 0, 49, 195, 238, 14, 35, 0, 0, 0,
];

/// Build a test router combining `etag_304` and `RequestDecompressionLayer`.
fn test_router() -> Router {
    Router::new()
        .route(
            "/api/catalog",
            get(|| async { Json(json!({ "items": ["paracetamol", "amoxicillin"] })) }),
        )
        .route(
            "/api/with-cookie",
            get(|| async {
                (
                    [(SET_COOKIE, "session=abc; HttpOnly")],
                    Json(json!({ "ok": true })),
                )
            }),
        )
        .route("/api/text", get(|| async { "plain text" }))
        .route(
            "/api/ingest",
            post(|Json(payload): Json<Value>| async move { Json(payload) }),
        )
        .route("/health", get(|| async { Json(json!({ "status": "ok" })) }))
        .layer(middleware::from_fn(etag_304))
        .layer(RequestDecompressionLayer::new())
}

/// Verify `GET /api/catalog` emits a weak `ETag` and returns `304 Not Modified` on match.
#[tokio::test]
async fn get_api_json_returns_etag_and_304_on_if_none_match() -> TestResult {
    let app = test_router();
    let req1 = Request::builder()
        .method(Method::GET)
        .uri("/api/catalog")
        .body(Body::empty())?;
    let resp1 = app.clone().oneshot(req1).await?;
    assert_eq!(resp1.status(), StatusCode::OK);
    let etag = resp1
        .headers()
        .get(ETAG)
        .and_then(|v| v.to_str().ok())
        .ok_or("missing etag header")?
        .to_owned();
    assert!(etag.starts_with("W/\""), "expected weak etag, got {etag}");

    let req_quoted = Request::builder()
        .method(Method::GET)
        .uri("/api/catalog")
        .header(IF_NONE_MATCH, "\"a,*,b\"")
        .body(Body::empty())?;
    assert_eq!(
        app.clone().oneshot(req_quoted).await?.status(),
        StatusCode::OK
    );

    let req2 = Request::builder()
        .method(Method::GET)
        .uri("/api/catalog")
        .header(IF_NONE_MATCH, format!("W/\"other\", {etag}"))
        .body(Body::empty())?;
    let resp2 = app.clone().oneshot(req2).await?;
    assert_eq!(resp2.status(), StatusCode::NOT_MODIFIED);
    let body2 = to_bytes(resp2.into_body(), 1024).await?;
    assert!(body2.is_empty(), "304 response must have empty body");

    let req3 = Request::builder()
        .method(Method::GET)
        .uri("/api/catalog")
        .header(IF_NONE_MATCH, "W/\"stale000000000000\"")
        .body(Body::empty())?;
    let resp3 = app.oneshot(req3).await?;
    assert_eq!(resp3.status(), StatusCode::OK);
    Ok(())
}

/// Verify responses with `Set-Cookie`, non-JSON bodies, and non-`/api/` routes are untouched.
#[tokio::test]
async fn skips_set_cookie_non_json_and_non_api_routes() -> TestResult {
    let app = test_router();
    for path in ["/api/with-cookie", "/api/text", "/health"] {
        let req = Request::builder()
            .method(Method::GET)
            .uri(path)
            .body(Body::empty())?;
        let resp = app.clone().oneshot(req).await?;
        assert_eq!(resp.status(), StatusCode::OK);
        assert!(
            !resp.headers().contains_key(ETAG),
            "unexpected ETag on {path}"
        );
    }
    Ok(())
}

/// Verify inbound `Content-Encoding: gzip` POST JSON payloads decompress transparently.
#[tokio::test]
async fn request_decompression_handles_gzip_json_post() -> TestResult {
    let app = test_router();
    let req = Request::builder()
        .method(Method::POST)
        .uri("/api/ingest")
        .header(CONTENT_TYPE, "application/json")
        .header(CONTENT_ENCODING, "gzip")
        .body(Body::from(GZIP_INGEST_FIXTURE))?;
    let resp = app.oneshot(req).await?.into_response();
    assert_eq!(resp.status(), StatusCode::OK);
    assert!(!resp.headers().contains_key(ETAG));
    let body = to_bytes(resp.into_body(), 4096).await?;
    let parsed: Value = serde_json::from_slice(&body)?;
    assert_eq!(parsed["patient_count"], 42);
    assert_eq!(parsed["ward"], "ICU-A");
    Ok(())
}

/// Verify CORS exposed headers include `ETag` and `X-Next-Cursor` for cross-origin pagination.
#[test]
fn cors_expose_headers_include_etag_and_next_cursor() {
    let headers = api_cors_expose_headers();
    let names: Vec<&str> = headers.iter().map(axum::http::HeaderName::as_str).collect();
    assert!(names.contains(&"etag"), "missing etag in {names:?}");
    assert!(
        names.contains(&"x-next-cursor"),
        "missing x-next-cursor in {names:?}"
    );
}
