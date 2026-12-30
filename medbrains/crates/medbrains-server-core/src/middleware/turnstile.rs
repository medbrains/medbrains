//! Canonical Cloudflare Turnstile Siteverify middleware for public HIS surfaces.
//!
//! When `TURNSTILE_SECRET` is unset (air-gapped on-prem installs or local dev),
//! requests pass through with zero external calls. When `TURNSTILE_SECRET` is set,
//! gated endpoints fail closed (`403 Forbidden`) unless Cloudflare Siteverify
//! confirms `success`, the exact expected `action`, and an allowlisted `hostname`.

use std::collections::HashSet;
use std::sync::OnceLock;
use std::time::Duration;

use axum::{extract::Request, http::HeaderMap, middleware::Next, response::Response};
use serde::Deserialize;

use crate::error::AppError;

const DEFAULT_VERIFY_URL: &str = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN_BYTES: usize = 2_048;
const VERIFY_TIMEOUT_SECS: u64 = 10;

/// Process-wide Turnstile settings parsed once from environment variables.
struct TurnstileConfig {
    sitekey: Option<String>,
    secret: Option<String>,
    hostnames: HashSet<String>,
    verify_url: String,
    client: reqwest::Client,
}

#[derive(Debug, Deserialize)]
struct SiteverifyResponse {
    success: bool,
    #[serde(default)]
    action: Option<String>,
    #[serde(default)]
    hostname: Option<String>,
    #[serde(default, rename = "error-codes")]
    error_codes: Vec<String>,
}

static CONFIG: OnceLock<TurnstileConfig> = OnceLock::new();

/// Loads the singleton Turnstile config from `TURNSTILE_*` environment variables.
fn config() -> &'static TurnstileConfig {
    CONFIG.get_or_init(|| {
        let sitekey = non_empty_env("TURNSTILE_SITEKEY");
        let secret = non_empty_env("TURNSTILE_SECRET");
        let hostnames = std::env::var("TURNSTILE_HOSTNAMES")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|h| !h.is_empty())
            .map(str::to_ascii_lowercase)
            .collect();
        let verify_url =
            non_empty_env("TURNSTILE_VERIFY_URL").unwrap_or_else(|| DEFAULT_VERIFY_URL.to_owned());
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(VERIFY_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        TurnstileConfig {
            sitekey,
            secret,
            hostnames,
            verify_url,
            client,
        }
    })
}

/// Returns the public Turnstile sitekey when enforcement is active, or `None` when disabled.
#[must_use]
pub fn sitekey() -> Option<String> {
    let cfg = config();
    if cfg.secret.is_some() {
        cfg.sitekey.clone()
    } else {
        None
    }
}

/// `GET /api/public/turnstile-config` — exposes public Turnstile sitekey (or `null` when off).
pub async fn config_handler() -> axum::Json<serde_json::Value> {
    axum::Json(serde_json::json!({ "sitekey": sitekey() }))
}

/// Axum middleware that enforces a verified Turnstile token for one exact action.
pub async fn require_turnstile(
    expected_action: &'static str,
    req: Request,
    next: Next,
) -> Result<Response, AppError> {
    verify_with_config(config(), req.headers(), expected_action).await?;
    Ok(next.run(req).await)
}

/// Axum middleware requiring Turnstile verification on `POST /api/auth/login` (`his_login`).
pub async fn require_his_login(req: Request, next: Next) -> Result<Response, AppError> {
    require_his_login_with_config(config(), req, next).await
}

/// Core `POST /api/auth/login` Turnstile guard parameterized on config for testing.
async fn require_his_login_with_config(
    cfg: &TurnstileConfig,
    req: Request,
    next: Next,
) -> Result<Response, AppError> {
    if req.method() == axum::http::Method::POST && req.uri().path() == "/api/auth/login" {
        verify_with_config(cfg, req.headers(), "his_login").await?;
    }
    Ok(next.run(req).await)
}

/// Axum middleware requiring Turnstile verification on public booking OTP & submit endpoints.
pub async fn require_public_booking(req: Request, next: Next) -> Result<Response, AppError> {
    if req.method() == axum::http::Method::POST {
        let action = match req.uri().path() {
            "/api/public/appointments/otp" => Some("booking_otp"),
            "/api/public/appointments/book" => Some("booking_submit"),
            _ => None,
        };
        if let Some(expected) = action {
            verify_with_config(config(), req.headers(), expected).await?;
        }
    }
    Ok(next.run(req).await)
}

/// Returns the public Turnstile config JSON (`{ "sitekey": Option<String> }`) for web forms.
#[allow(clippy::unused_async)]
pub async fn public_config_handler() -> axum::Json<serde_json::Value> {
    axum::Json(serde_json::json!({ "sitekey": sitekey() }))
}

/// Verifies `X-Turnstile-Token` against Cloudflare Siteverify with strict fail-closed checks.
async fn verify_with_config(
    cfg: &TurnstileConfig,
    headers: &HeaderMap,
    expected_action: &str,
) -> Result<(), AppError> {
    let Some(secret) = cfg.secret.as_deref() else {
        return Ok(());
    };
    if cfg.hostnames.is_empty() {
        tracing::error!("TURNSTILE_SECRET is set but TURNSTILE_HOSTNAMES is empty; failing closed");
        return Err(AppError::Forbidden);
    }
    let token = headers
        .get("x-turnstile-token")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|t| !t.is_empty() && t.len() <= MAX_TOKEN_BYTES)
        .ok_or(AppError::Forbidden)?;

    let mut params = vec![("secret", secret), ("response", token)];
    let remote_ip = extract_client_ip(headers);
    if let Some(ip) = remote_ip.as_deref() {
        params.push(("remoteip", ip));
    }

    let resp = cfg
        .client
        .post(&cfg.verify_url)
        .form(&params)
        .send()
        .await
        .map_err(|err| {
            tracing::warn!(%err, "Turnstile siteverify network failure");
            AppError::ServiceUnavailable(
                "Bot verification service temporarily unavailable; please retry".to_owned(),
            )
        })?;
    if !resp.status().is_success() {
        tracing::warn!(status = %resp.status(), "Turnstile siteverify non-2xx");
        return Err(AppError::ServiceUnavailable(
            "Bot verification service temporarily unavailable; please retry".to_owned(),
        ));
    }
    let parsed: SiteverifyResponse = resp.json().await.map_err(|err| {
        tracing::warn!(%err, "Turnstile siteverify malformed JSON");
        AppError::ServiceUnavailable(
            "Bot verification service temporarily unavailable; please retry".to_owned(),
        )
    })?;
    check_outcome(&parsed, expected_action, &cfg.hostnames)
}

/// Checks `success`, exact `action`, and allowlisted `hostname`.
fn check_outcome(
    parsed: &SiteverifyResponse,
    expected_action: &str,
    hostnames: &HashSet<String>,
) -> Result<(), AppError> {
    let host_ok = parsed
        .hostname
        .as_deref()
        .map(str::to_ascii_lowercase)
        .is_some_and(|h| hostnames.contains(&h));
    if parsed.success && parsed.action.as_deref() == Some(expected_action) && host_ok {
        return Ok(());
    }
    tracing::warn!(
        success = parsed.success,
        action = ?parsed.action,
        expected_action,
        hostname = ?parsed.hostname,
        errors = ?parsed.error_codes,
        "Turnstile verification rejected"
    );
    Err(AppError::Forbidden)
}

/// Extracts the visitor IP from Cloudflare or reverse-proxy forwarding headers.
fn extract_client_ip(headers: &HeaderMap) -> Option<String> {
    for name in ["cf-connecting-ip", "x-forwarded-for", "x-real-ip"] {
        if let Some(val) = headers.get(name).and_then(|v| v.to_str().ok()) {
            let first = val.split(',').next().map_or("", str::trim);
            if !first.is_empty() && first.len() <= 64 {
                return Some(first.to_owned());
            }
        }
    }
    None
}

/// Reads an optional trimmed non-empty environment variable.
fn non_empty_env(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::sync::Arc;

    use axum::body::Body;
    use axum::http::{HeaderMap, HeaderValue, Request as HttpRequest, StatusCode};
    use axum::{Router, middleware::from_fn, response::IntoResponse, routing::post};
    use tower::ServiceExt;

    use super::{
        AppError, MAX_TOKEN_BYTES, SiteverifyResponse, TurnstileConfig, check_outcome,
        require_his_login_with_config, verify_with_config,
    };

    type TestResult = Result<(), Box<dyn std::error::Error>>;

    fn cfg(secret: Option<&str>, hosts: &[&str], url: &str) -> TurnstileConfig {
        let hostnames = hosts.iter().map(|h| (*h).to_owned()).collect();
        let (sitekey, secret, verify_url) = (Some("sk".into()), secret.map(Into::into), url.into());
        TurnstileConfig {
            sitekey,
            secret,
            hostnames,
            verify_url,
            client: reqwest::Client::new(),
        }
    }

    async fn mock_sv(st: StatusCode, body: &'static str) -> Result<String, std::io::Error> {
        let app = Router::new().route("/v", post(move || async move { (st, body) }));
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let addr = l.local_addr()?;
        tokio::spawn(async move {
            let _ = axum::serve(l, app).await;
        });
        Ok(format!("http://{addr}/v"))
    }

    /// Confirms matching success + action + allowlisted hostname passes and mismatches fail closed.
    #[test]
    fn outcome_validation_is_strict() {
        let hosts = HashSet::from(["app.medbrains.in".to_owned(), "www.medbrains.in".to_owned()]);
        let ok = SiteverifyResponse {
            success: true,
            action: Some("enquiry".into()),
            hostname: Some("www.medbrains.in".into()),
            error_codes: vec![],
        };
        assert!(check_outcome(&ok, "enquiry", &hosts).is_ok());
        assert!(check_outcome(&ok, "his_login", &hosts).is_err());

        let bad_host = SiteverifyResponse {
            success: true,
            action: Some("enquiry".into()),
            hostname: Some("localhost".into()),
            error_codes: vec![],
        };
        assert!(check_outcome(&bad_host, "enquiry", &hosts).is_err());
    }

    async fn status_of(c: &TurnstileConfig, h: &HeaderMap) -> u16 {
        match verify_with_config(c, h, "e").await {
            Ok(()) => 200,
            Err(AppError::Forbidden) => 403,
            Err(AppError::ServiceUnavailable(_)) => 503,
            Err(_) => 0,
        }
    }

    #[tokio::test]
    async fn verify_and_middleware_enforce_fail_closed_paths() -> TestResult {
        let (empty, h, dead) = (
            HeaderMap::new(),
            &["app.medbrains.in"][..],
            "http://127.0.0.1:1/v",
        );
        assert_eq!(status_of(&cfg(None, &[], dead), &empty).await, 200);
        assert_eq!(status_of(&cfg(Some("s"), &[], dead), &empty).await, 403);
        let on = cfg(Some("s"), h, dead);
        assert_eq!(status_of(&on, &empty).await, 403);
        let mut big = HeaderMap::new();
        big.insert(
            "x-turnstile-token",
            HeaderValue::from_str(&"a".repeat(MAX_TOKEN_BYTES + 1))?,
        );
        assert_eq!(status_of(&on, &big).await, 403);

        let mut hdrs = HeaderMap::new();
        hdrs.insert("x-turnstile-token", HeaderValue::from_static("tok"));
        hdrs.insert("cf-connecting-ip", HeaderValue::from_static("203.0.113.10"));
        let rej = r#"{"success":false,"error-codes":["bad"]}"#;
        let ok_e = r#"{"success":true,"action":"e","hostname":"app.medbrains.in"}"#;
        let ok_l = r#"{"success":true,"action":"his_login","hostname":"app.medbrains.in"}"#;
        for (st, body, want) in [
            (StatusCode::INTERNAL_SERVER_ERROR, "down", 503),
            (StatusCode::OK, "{bad", 503),
            (StatusCode::OK, rej, 403),
            (StatusCode::OK, ok_l, 403),
            (StatusCode::OK, ok_e, 200),
        ] {
            let u = mock_sv(st, body).await?;
            assert_eq!(status_of(&cfg(Some("s"), h, &u), &hdrs).await, want);
        }

        let shared = Arc::new(cfg(Some("s"), h, &mock_sv(StatusCode::OK, ok_l).await?));
        let ok = || async { StatusCode::OK.into_response() };
        let app = Router::new().route(
            "/api/auth/login",
            post(ok).get(ok).layer(from_fn(move |r, n| {
                let c = Arc::clone(&shared);
                async move { require_his_login_with_config(&c, r, n).await }
            })),
        );
        let (st_ok, st_403) = (StatusCode::OK, StatusCode::FORBIDDEN);
        for (m, tok, want) in [
            ("POST", None, st_403),
            ("POST", Some("t"), st_ok),
            ("GET", None, st_ok),
        ] {
            let mut b = HttpRequest::builder().method(m).uri("/api/auth/login");
            if let Some(t) = tok {
                b = b.header("x-turnstile-token", t);
            }
            let r = app.clone().oneshot(b.body(Body::empty())?).await?;
            assert_eq!(r.status(), want);
        }
        Ok(())
    }
}
