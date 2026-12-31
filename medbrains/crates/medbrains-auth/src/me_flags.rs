//! Hospital-wide facts `GET /api/auth/me` tells every user: whether copying
//! out of the app is restricted, and whether the hospital can send email.
//!
//! The "verify your email" banner asks the user to click a link in a message.
//! A hospital with no sender configured never sends one (the outbox runs the
//! email as a stub), so the banner asked for something impossible on every
//! screen. The sender needs a from-address, from the hospital's email settings
//! (`tenant_settings` `email`/`config`) or the server's `EMAIL_FROM_ADDRESS`
//! secret, the same two places `medbrains-outbox` reads it from.

use medbrains_core::secrets::SecretResolver;
use medbrains_server_core::error::AppError;
use serde::Serialize;
use sqlx::PgConnection;
use std::collections::HashMap;
use uuid::Uuid;

/// Response returned by `GET /api/auth/me`.
#[derive(Debug, Serialize)]
pub struct MeResponse {
    #[serde(flatten)]
    pub user: crate::UserInfo,
    pub permissions: Vec<String>,
    pub field_access: HashMap<String, String>,
    pub mfa_enabled: bool,
    /// Tenant policy mandates MFA for this role and it isn't set up yet.
    pub mfa_enrollment_required: bool,
    /// Module codes the tenant's edition has switched OFF (`disabled`/`coming_soon`).
    pub disabled_modules: Vec<String>,
    /// The tenant restricts copying data out of the app (`security.restrict_copy`).
    pub restrict_copy: bool,
    /// The hospital can send email, so asking the user to verify theirs makes sense.
    pub email_can_send: bool,
    /// Sorted department names assigned to the caller (`claims.department_ids`).
    pub department_names: Vec<String>,
}

/// Is a from-address set in this hospital's email settings?
async fn email_configured(conn: &mut PgConnection, tenant_id: Uuid) -> Result<bool, AppError> {
    let set = sqlx::query_scalar!(
        r#"SELECT COALESCE(btrim(value ->> 'from_address'), '') <> '' AS "set!" FROM tenant_settings
         WHERE tenant_id = $1 AND category = 'email' AND key = 'config' AND deleted_at IS NULL"#,
        tenant_id
    )
    .fetch_optional(conn)
    .await?;
    Ok(set.unwrap_or(false))
}

/// Can the hospital send email: its own from-address, else the server's
/// `EMAIL_FROM_ADDRESS` secret. An unreadable secret store counts as "can
/// send", so a hiccup shows the banner as before rather than hiding it.
pub(crate) async fn email_can_send(configured: bool, secrets: &dyn SecretResolver) -> bool {
    if configured {
        return true;
    }
    match secrets.get("EMAIL_FROM_ADDRESS").await {
        Ok(value) => !value.trim().is_empty(),
        Err(medbrains_core::secrets::SecretError::NotFound(_)) => false,
        Err(_) => true,
    }
}

/// Department names the caller belongs to (`claims.department_ids`), sorted by name.
pub(crate) async fn department_names(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    department_ids: &[Uuid],
) -> Result<Vec<String>, AppError> {
    if department_ids.is_empty() {
        return Ok(Vec::new());
    }
    Ok(sqlx::query_scalar::<_, String>(
        "SELECT name FROM departments \
         WHERE tenant_id = $1 AND id = ANY($2) AND deleted_at IS NULL \
         ORDER BY name",
    )
    .bind(tenant_id)
    .bind(department_ids)
    .fetch_all(conn)
    .await?)
}

/// The hospital restricts copying data out of the app (`security.restrict_copy`).
async fn restrict_copy(conn: &mut PgConnection, tenant_id: Uuid) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar!(
        r#"SELECT EXISTS(SELECT 1 FROM tenant_settings WHERE tenant_id = $1
         AND category = 'security' AND key = 'restrict_copy'
         AND value IN ('true'::jsonb, '"true"'::jsonb)) AS "restricted!""#,
        tenant_id
    )
    .fetch_one(conn)
    .await?)
}

/// Both settings `me` reads in its transaction: copy restriction, email configured.
pub(crate) async fn read(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<(bool, bool), AppError> {
    Ok((
        restrict_copy(&mut *conn, tenant_id).await?,
        email_configured(conn, tenant_id).await?,
    ))
}
