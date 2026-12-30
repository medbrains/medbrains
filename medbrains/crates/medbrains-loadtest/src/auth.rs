//! Shared sign-in and TLS configuration helpers for `medbrains-loadtest`.

use serde_json::json;

/// One sign-in for the whole run, shared by every virtual user: the box limits sign-ins to 5 a
/// minute per address on purpose, so sign-in is not what this tool measures.
pub(crate) static SHARED_SESSION: tokio::sync::OnceCell<(String, String)> =
    tokio::sync::OnceCell::const_new();

/// Skips TLS certificate checks only under `LOADTEST_INSECURE_TLS=1` (a self-signed test box).
pub(crate) static INSECURE_TLS: std::sync::LazyLock<bool> =
    std::sync::LazyLock::new(|| std::env::var("LOADTEST_INSECURE_TLS").is_ok_and(|v| v == "1"));

/// Signs in once (outside goose's metrics) and returns the session's cookie header and CSRF token.
pub(crate) async fn shared_session(base: &str) -> Result<(String, String), String> {
    let username = std::env::var("LOADTEST_USERNAME").unwrap_or_else(|_| "admin".to_owned());
    let password = std::env::var("LOADTEST_PASSWORD").unwrap_or_else(|_| "admin123".to_owned());
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(*INSECURE_TLS)
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .post(format!("{base}/api/auth/login"))
        .header("Content-Type", "application/json")
        .body(json!({ "username": username, "password": password }).to_string())
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let cookies: Vec<String> = resp
        .headers()
        .get_all("set-cookie")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .filter_map(|v| v.split(';').next().map(str::to_owned))
        .collect();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    let csrf = serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| {
            v.get("csrf_token")
                .and_then(|t| t.as_str())
                .map(str::to_owned)
        })
        .ok_or_else(|| {
            format!(
                "sign-in {status}: {}",
                text.chars().take(200).collect::<String>()
            )
        })?;
    Ok((cookies.join("; "), csrf))
}
