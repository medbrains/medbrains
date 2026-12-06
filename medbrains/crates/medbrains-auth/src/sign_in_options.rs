//! How a hospital lets its staff sign in — asked before anyone signs in.
//!
//! The sign-in screen starts with the hospital: its code, or the hospital's
//! own domain the page was opened on. The answer is that hospital's name and
//! its methods — its own identity providers ("Sign in with Microsoft") and
//! whether passwords are accepted — and nothing else: no users, no patients,
//! no other hospital's providers.

use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use medbrains_server_core::{error::AppError, state::AppState};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Deserialize)]
pub(crate) struct SignInOptionsQuery {
    /// The hospital code the person typed (or the app's QR carried).
    pub(crate) code: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub(crate) struct IdentityProvider {
    pub(crate) id: Uuid,
    pub(crate) name: String,
    pub(crate) protocol: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct SignInOptions {
    /// This install serves one hospital, so the page offers no way to change it.
    pub(crate) single_hospital: bool,
    pub(crate) code: String,
    pub(crate) name: String,
    /// Username and password are accepted. When a hospital turns passwords
    /// off, its named break-glass admin still may — that path is not shown.
    pub(crate) password: bool,
    pub(crate) providers: Vec<IdentityProvider>,
    /// The public demo's shared login, shown on its sign-in page. Absent on
    /// every hospital install: see [`demo_login`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) demo_login: Option<DemoLogin>,
}

/// The public demo server's logins. Its data is made up and reset every
/// night, so they are no secret (decision 2026-12-06).
#[derive(Debug, PartialEq, Eq, Serialize)]
pub(crate) struct DemoLogin {
    /// One password shared by every demo login.
    pub(crate) password: String,
    pub(crate) users: Vec<DemoUser>,
}

/// One demo login: the role a visitor picks, and its username.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub(crate) struct DemoUser {
    pub(crate) label: String,
    pub(crate) username: String,
}

/// Turns the demo on; without it the demo logins are never served.
const DEMO_MODE: &str = "MEDBRAINS_DEMO_MODE";
/// The demo logins, `label:username` pairs separated by commas.
const DEMO_USERS: &str = "MEDBRAINS_DEMO_SIGNIN_USERS";
/// The password every demo login shares.
const DEMO_PASSWORD: &str = "MEDBRAINS_DEMO_SIGNIN_PASSWORD";
/// At most this many logins are listed; the rest of the setting is ignored.
const MAX_DEMO_USERS: usize = 8;

/// The demo logins from this process's settings. Only the demo server sets
/// all three, so a hospital install that copied one setting shows nothing.
fn demo_login() -> Option<DemoLogin> {
    let read = |name| std::env::var(name).ok();
    demo_login_from(
        read(DEMO_MODE).as_deref(),
        read(DEMO_USERS),
        read(DEMO_PASSWORD),
    )
}

/// The demo logins, only when demo mode is exactly `true`, the password is
/// not blank and at least one `label:username` pair is well formed. Pairs
/// missing either half are skipped. Separate from [`demo_login`] so the rule
/// is testable without touching the process environment.
fn demo_login_from(
    mode: Option<&str>,
    users: Option<String>,
    password: Option<String>,
) -> Option<DemoLogin> {
    if mode != Some("true") {
        return None;
    }
    let password = password.filter(|p| !p.trim().is_empty())?;
    let users: Vec<DemoUser> = users?
        .split(',')
        .filter_map(|pair| {
            let (label, username) = pair.split_once(':')?;
            let (label, username) = (label.trim(), username.trim());
            (!label.is_empty() && !username.is_empty()).then(|| DemoUser {
                label: label.to_owned(),
                username: username.to_owned(),
            })
        })
        .take(MAX_DEMO_USERS)
        .collect();
    (!users.is_empty()).then_some(DemoLogin { password, users })
}

/// The demo logins, with a warning logged the first time they are served so
/// a hospital that set them by mistake sees it in its logs.
fn demo_login_logged() -> Option<DemoLogin> {
    static WARNED: std::sync::Once = std::sync::Once::new();
    let demo = demo_login();
    if demo.is_some() {
        WARNED.call_once(|| {
            tracing::warn!(
                "{DEMO_MODE}=true: the sign-in page shows the demo logins to everyone. \
             Only the public demo, with made-up data, may run like this."
            );
        });
    }
    demo
}

/// `GET /api/auth/sign-in-options?code=HOSPA` — public. Without a code, the
/// hospital whose own domain the request came to, or `null` when the domain is
/// no hospital's, so the page asks for the code. A code naming no active
/// hospital is 404.
///
/// The no-code lookup runs on every visit to the sign-in page. Answering it
/// 404 was correct but put a failed request in every browser console on the
/// way in; "no hospital here" is an ordinary answer, not an error.
pub(crate) async fn sign_in_options(
    State(state): State<AppState>,
    Query(query): Query<SignInOptionsQuery>,
    headers: HeaderMap,
) -> Result<Json<Option<SignInOptions>>, AppError> {
    // An unknown code is "no such hospital"; a fault stays a fault, so an
    // outage never reads as a wrong code.
    let by_code = query.code.as_deref().is_some_and(|c| !c.trim().is_empty());
    let tenant_id =
        match crate::hospital::login_tenant(&state.db, query.code.as_deref(), &headers).await {
            Ok(Some(id)) => id,
            Ok(None) | Err(AppError::Unauthorized) if by_code => return Err(AppError::NotFound),
            Ok(None) | Err(AppError::Unauthorized) => return Ok(Json(None)),
            Err(other) => return Err(other),
        };
    let (code, name): (String, String) =
        sqlx::query_as("SELECT code, name FROM tenants WHERE id = $1")
            .bind(tenant_id)
            .fetch_one(&state.db)
            .await?;
    // Providers and settings are row-level secured: read them as the hospital.
    let mut conn = medbrains_db::pool::tenant_conn(&state.db, &tenant_id).await?;
    let providers = sqlx::query_as::<_, IdentityProvider>(
        "SELECT id, name, protocol FROM identity_providers \
          WHERE tenant_id = $1 AND is_active ORDER BY name",
    )
    .bind(tenant_id)
    .fetch_all(&mut *conn)
    .await?;
    let disabled: Option<serde_json::Value> = sqlx::query_scalar(
        "SELECT value FROM tenant_settings \
          WHERE tenant_id = $1 AND category = 'auth' AND key = 'password_login_disabled' \
            AND deleted_at IS NULL",
    )
    .bind(tenant_id)
    .fetch_optional(&mut *conn)
    .await?;
    let password_off =
        disabled.is_some_and(|v| v.as_bool() == Some(true) || v.as_str() == Some("true"));
    Ok(Json(Some(SignInOptions {
        single_hospital: crate::hospital::is_single_hospital(),
        code,
        name,
        password: !password_off,
        providers,
        demo_login: demo_login_logged(),
    })))
}

#[cfg(test)]
mod tests {
    use super::{DemoLogin, DemoUser, demo_login_from};

    fn some(v: &str) -> Option<String> {
        Some(v.to_owned())
    }

    fn user(label: &str, username: &str) -> DemoUser {
        DemoUser {
            label: label.into(),
            username: username.into(),
        }
    }

    #[test]
    fn the_demo_logins_are_served_only_when_all_three_settings_are_set() {
        assert_eq!(
            demo_login_from(
                Some("true"),
                some("Admin:admin, Doctor:dr_arjun,broken,:nobody"),
                some("medbrains123")
            ),
            Some(DemoLogin {
                password: "medbrains123".into(),
                users: vec![user("Admin", "admin"), user("Doctor", "dr_arjun")],
            })
        );
        for (mode, users, pass) in [
            (None, None, None),
            (None, some("Admin:admin"), some("medbrains123")),
            (Some("false"), some("Admin:admin"), some("medbrains123")),
            (Some("TRUE"), some("Admin:admin"), some("medbrains123")),
            (Some("true"), None, some("medbrains123")),
            (Some("true"), some("Admin:admin"), None),
            (Some("true"), some("Admin:admin"), some(" ")),
            (Some("true"), some("admin"), some("medbrains123")),
        ] {
            assert_eq!(demo_login_from(mode, users, pass), None);
        }
    }
}
