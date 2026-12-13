//! Conditional weak-ETag (`304 Not Modified`) middleware for buffered `GET /api/*` JSON responses.
//!
//! Runs inside `CompressionLayer` after authentication and authorization, so denied requests never
//! emit an `ETag`. Computes a deterministic weak `ETag` (`W/"<16-hex-sha256>"`) over bounded JSON
//! responses (<= 4 MiB) and returns `304 Not Modified` with a zero-byte body when the client's
//! `If-None-Match` header matches, eliminating redundant transfer on unchanged clinical lists and
//! master catalogs.

#[cfg(test)]
#[path = "etag_304_tests.rs"]
mod tests;

use axum::{
    body::{Body, to_bytes},
    extract::Request,
    http::{
        HeaderValue, Method, StatusCode,
        header::{CONTENT_LENGTH, CONTENT_TYPE, ETAG, IF_NONE_MATCH, SET_COOKIE},
    },
    middleware::Next,
    response::Response,
};
use http_body::Body as _;
use sha2::{Digest, Sha256};

const MAX_ETAG_BODY_BYTES: usize = 4 * 1024 * 1024;

/// Format a deterministic RFC 9110 weak `ETag` from the first 8 bytes of the SHA-256 digest.
fn weak_etag_for(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(20);
    out.push_str("W/\"");
    for b in &digest[..8] {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out.push('"');
    out
}

/// Return true if any RFC 9110 entity-tag in `if_none_match` matches `etag` (weak comparison).
fn matches_if_none_match(if_none_match: &str, etag: &str) -> bool {
    let trimmed_all = if_none_match.trim();
    if trimmed_all == "*" {
        return true;
    }
    let target = etag.strip_prefix("W/").unwrap_or(etag);
    let (mut start, mut in_quotes, bytes) = (0usize, false, trimmed_all.as_bytes());
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'"' {
            in_quotes = !in_quotes;
        } else if b == b',' && !in_quotes {
            let tok = trimmed_all[start..i].trim();
            if tok.strip_prefix("W/").unwrap_or(tok) == target {
                return true;
            }
            start = i + 1;
        }
    }
    let last = trimmed_all[start..].trim();
    last.strip_prefix("W/").unwrap_or(last) == target
}

/// Standard API CORS allow-headers including `Content-Encoding` and `If-None-Match`.
#[must_use]
pub fn api_cors_headers() -> [axum::http::HeaderName; 6] {
    [
        CONTENT_TYPE,
        axum::http::header::CONTENT_ENCODING,
        IF_NONE_MATCH,
        axum::http::header::AUTHORIZATION,
        axum::http::HeaderName::from_static("x-csrf-token"),
        axum::http::HeaderName::from_static("x-medbrains-client"),
    ]
}

/// Standard API CORS allow-methods for MedBrains HTTP endpoints.
#[must_use]
pub fn api_cors_methods() -> [Method; 6] {
    [
        Method::GET,
        Method::POST,
        Method::PUT,
        Method::DELETE,
        Method::PATCH,
        Method::OPTIONS,
    ]
}

/// Standard API CORS expose-headers so cross-origin browsers can read `ETag` and `X-Next-Cursor`.
#[must_use]
pub fn api_cors_expose_headers() -> [axum::http::HeaderName; 2] {
    [ETAG, axum::http::HeaderName::from_static("x-next-cursor")]
}

/// Emit weak `ETag` and answer `304 Not Modified` on unchanged `GET /api/*` JSON responses.
pub async fn etag_304(request: Request, next: Next) -> Response {
    if request.method() != Method::GET || !request.uri().path().starts_with("/api/") {
        return next.run(request).await;
    }
    let inm = request
        .headers()
        .get(IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let response = next.run(request).await;
    if response.status() != StatusCode::OK
        || response.headers().contains_key(ETAG)
        || response.headers().contains_key(SET_COOKIE)
    {
        return response;
    }
    let is_json = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|ct| ct.starts_with("application/json"));
    let exact_len = response.body().size_hint().exact();
    if !is_json || exact_len.is_none_or(|n| n as usize > MAX_ETAG_BODY_BYTES) {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    let Ok(bytes) = to_bytes(body, MAX_ETAG_BODY_BYTES).await else {
        return Response::from_parts(parts, Body::empty());
    };
    let tag = weak_etag_for(&bytes);
    if let Ok(val) = HeaderValue::from_str(&tag) {
        parts.headers.insert(ETAG, val);
    }
    if inm
        .as_deref()
        .is_some_and(|hdr| matches_if_none_match(hdr, &tag))
    {
        parts.status = StatusCode::NOT_MODIFIED;
        parts.headers.remove(CONTENT_LENGTH);
        return Response::from_parts(parts, Body::empty());
    }
    Response::from_parts(parts, Body::from(bytes))
}
