#![cfg(test)]

use axum::http::header::SET_COOKIE;
use axum::response::IntoResponse;
use medbrains_server_core::state::CookieConfig;

use super::logout_response;

/// Builds a test cookie config for HTTPS browser sessions.
fn test_cookie_config() -> CookieConfig {
    CookieConfig {
        domain: None,
        secure: true,
        cors_origin: "https://hms.example.test".to_owned(),
    }
}

/// Self-logout clears every session cookie (including `step_up`) and emits `Clear-Site-Data`.
#[test]
fn self_logout_clears_step_up_and_emits_clear_site_data() {
    let resp = logout_response(&test_cookie_config(), true).into_response();
    let headers = resp.headers();
    assert_eq!(
        headers.get("clear-site-data").and_then(|v| v.to_str().ok()),
        Some("\"cache\", \"cookies\", \"storage\"")
    );
    let cookies: Vec<&str> = headers
        .get_all(SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .collect();
    for name in ["access_token=", "refresh_token=", "csrf_token=", "step_up="] {
        assert!(
            cookies
                .iter()
                .any(|c| c.starts_with(name) && c.contains("Max-Age=0")),
            "expected expired cookie for {name}, got {cookies:?}"
        );
    }
}

/// Admin force-logout of another user must never clear the admin's own cookies or site data.
#[test]
fn admin_force_logout_preserves_caller_cookies_and_site_data() {
    let resp = logout_response(&test_cookie_config(), false).into_response();
    let headers = resp.headers();
    assert!(headers.get("clear-site-data").is_none());
    assert_eq!(headers.get_all(SET_COOKIE).iter().count(), 0);
}
