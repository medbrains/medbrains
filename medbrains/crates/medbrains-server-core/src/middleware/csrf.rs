use axum::{
    extract::Request,
    http::{
        Method,
        header::{AUTHORIZATION, COOKIE},
    },
    middleware::Next,
    response::Response,
};

use crate::{
    error::AppError,
    middleware::auth::{AuthMethod, cookie_from_headers},
};

/// Header browsers attach to indicate the relationship between initiator and target origin.
const SEC_FETCH_SITE: &str = "sec-fetch-site";

/// Public webhook, callback, and booking path prefixes allowed to receive cross-site mutations.
const CROSS_SITE_EXEMPT_PREFIXES: &[&str] = &[
    "/api/webhooks/",
    "/api/public/",
    "/api/abdm/callbacks/",
    "/api/abdm/gateway/callback",
    "/api/nhcx/",
];

/// CSRF double-submit validation middleware.
///
/// Skips for safe HTTP methods (GET, HEAD, OPTIONS) and for Bearer-authenticated
/// requests (mobile/API clients). For cookie-authenticated mutations, validates
/// that the `csrf_token` cookie matches the `X-CSRF-Token` header.
pub async fn csrf_middleware(request: Request, next: Next) -> Result<Response, AppError> {
    let method = request.method().clone();

    // Safe methods don't need CSRF protection
    if method == Method::GET || method == Method::HEAD || method == Method::OPTIONS {
        return Ok(next.run(request).await);
    }

    // Bearer-authenticated requests (mobile/API) skip CSRF
    if let Some(auth_method) = request.extensions().get::<AuthMethod>()
        && matches!(auth_method, AuthMethod::Bearer)
    {
        return Ok(next.run(request).await);
    }
    if request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("Bearer "))
    {
        return Ok(next.run(request).await);
    }

    // For cookie-authenticated mutations: validate double-submit
    let csrf_cookie = cookie_from_headers(request.headers(), "csrf_token");
    let csrf_header = request
        .headers()
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok());

    match (csrf_cookie, csrf_header) {
        (Some(cookie_val), Some(header_val)) if cookie_val == header_val => {
            Ok(next.run(request).await)
        }
        _ => {
            tracing::warn!("CSRF validation failed");
            Err(AppError::Forbidden)
        }
    }
}

/// Returns true when `request` is a browser cross-site mutation that must be blocked.
fn is_blocked_cross_site_mutation(req: &Request) -> bool {
    let mutation = matches!(
        *req.method(),
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    );
    let cross_site = req
        .headers()
        .get(SEC_FETCH_SITE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("cross-site"));
    let exempt = CROSS_SITE_EXEMPT_PREFIXES
        .iter()
        .any(|p| req.uri().path().starts_with(p));
    let explicit_token = !req.headers().contains_key(COOKIE)
        && (matches!(
            req.extensions().get::<AuthMethod>(),
            Some(AuthMethod::Bearer | AuthMethod::ApiKey)
        ) || req
            .headers()
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("Bearer "))
            || req.headers().contains_key("x-api-key"));
    mutation && cross_site && !exempt && !explicit_token
}

/// Rejects browser cross-site mutations (`Sec-Fetch-Site: cross-site`) per W3C Fetch Metadata.
///
/// Allows safe methods, absent `Sec-Fetch-Site` (mobile/CLI/webhooks), `same-origin`/`same-site`/
/// `none`, cookie-free Bearer/API-key calls, and explicit public/webhook/ABDM/NHCX paths.
///
/// # Errors
/// Returns `AppError::ForbiddenReason` (`403 Forbidden`) when a cross-site mutation is blocked.
pub async fn reject_cross_site_mutations(
    request: Request,
    next: Next,
) -> Result<Response, AppError> {
    if is_blocked_cross_site_mutation(&request) {
        tracing::warn!(method = %request.method(), path = %request.uri().path(), "blocked cross-site mutation");
        return Err(AppError::ForbiddenReason(
            "Cross-site state-changing requests are forbidden.".to_owned(),
        ));
    }
    Ok(next.run(request).await)
}

#[cfg(test)]
mod fetch_metadata_tests {
    use super::reject_cross_site_mutations;
    use axum::body::{Body, to_bytes};
    use axum::http::{Method, Request, StatusCode};
    use axum::{Router, middleware::from_fn, routing::any};
    use tower::ServiceExt;

    /// Sends one request with optional `Sec-Fetch-Site` and extra header.
    async fn call(
        m: Method,
        uri: &str,
        site: Option<&str>,
        extra: Option<(&str, &str)>,
    ) -> Result<(StatusCode, String), Box<dyn std::error::Error>> {
        let app = Router::new()
            .route("/{*path}", any(|| async { StatusCode::OK }))
            .layer(from_fn(reject_cross_site_mutations));
        let mut req = Request::builder().method(m).uri(uri);
        if let Some(v) = site {
            req = req.header("sec-fetch-site", v);
        }
        if let Some((k, v)) = extra {
            req = req.header(k, v);
        }
        let resp = app.oneshot(req.body(Body::empty())?).await?;
        let st = resp.status();
        let body = String::from_utf8(to_bytes(resp.into_body(), 4096).await?.to_vec())?;
        Ok((st, body))
    }

    #[tokio::test]
    async fn enforces_fetch_metadata_guard() -> Result<(), Box<dyn std::error::Error>> {
        let (ck, xs) = (Some(("cookie", "a=1")), Some("cross-site"));
        for (m, v) in [
            (Method::POST, "cross-site"),
            (Method::DELETE, " Cross-Site "),
            (Method::PUT, "CROSS-SITE"),
            (Method::PATCH, "cross-site"),
        ] {
            let (st, body) = call(m, "/api/patients/1", Some(v), ck).await?;
            assert_eq!(st, StatusCode::FORBIDDEN);
            let parsed: serde_json::Value = serde_json::from_str(&body)?;
            assert_eq!(parsed["error"], "forbidden");
        }
        for s in [Some("same-origin"), Some("same-site"), Some("none"), None] {
            assert_eq!(
                call(Method::POST, "/api/patients", s, ck).await?.0,
                StatusCode::OK
            );
        }
        for m in [Method::GET, Method::HEAD, Method::OPTIONS] {
            assert_eq!(call(m, "/api/patients", xs, None).await?.0, StatusCode::OK);
        }
        let exempt = [
            "/api/webhooks/razorpay",
            "/api/public/appointments/book",
            "/api/abdm/callbacks/hiu",
            "/api/abdm/gateway/callback",
            "/api/nhcx/claims",
        ];
        for p in exempt {
            assert_eq!(call(Method::POST, p, xs, None).await?.0, StatusCode::OK);
        }
        let tok = Some(("authorization", "Bearer tok"));
        assert_eq!(
            call(Method::POST, "/api/patients", xs, tok).await?.0,
            StatusCode::OK
        );
        Ok(())
    }

    /// Sends a POST request through `csrf_middleware` with multiple separate `Cookie` headers.
    async fn call_csrf_split(
        cookies: &[&str],
        csrf_header: Option<&str>,
    ) -> Result<StatusCode, Box<dyn std::error::Error>> {
        let app = Router::new()
            .route("/api/patients", any(|| async { StatusCode::OK }))
            .layer(from_fn(super::csrf_middleware));
        let mut req = Request::builder().method(Method::POST).uri("/api/patients");
        for cookie in cookies {
            req = req.header("cookie", *cookie);
        }
        if let Some(token) = csrf_header {
            req = req.header("x-csrf-token", token);
        }
        let resp = app.oneshot(req.body(Body::empty())?).await?;
        Ok(resp.status())
    }

    /// CSRF double-submit succeeds when `csrf_token` arrives in a later HTTP/2 `Cookie` header.
    #[tokio::test]
    async fn csrf_middleware_finds_token_in_split_cookie_headers()
    -> Result<(), Box<dyn std::error::Error>> {
        let split = ["refresh_token=r", "access_token=a", "csrf_token=tok123"];
        assert_eq!(
            call_csrf_split(&split, Some("tok123")).await?,
            StatusCode::OK
        );
        assert_eq!(
            call_csrf_split(&split, Some("wrong")).await?,
            StatusCode::FORBIDDEN
        );
        assert_eq!(call_csrf_split(&split, None).await?, StatusCode::FORBIDDEN);
        Ok(())
    }
}
