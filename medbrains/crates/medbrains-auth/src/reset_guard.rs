//! Second-factor enforcement on password resets for privileged/MFA accounts (#6030).

use medbrains_server_core::{error::AppError, state::AppState};
use uuid::Uuid;

/// Verify an MFA code during password login using the server's secret resolver.
pub(crate) async fn verify_login_mfa(
    state: &AppState,
    tenant_id: Uuid,
    user_id: Uuid,
    code: &str,
) -> Result<bool, AppError> {
    let s = state.secret_resolver.as_ref();
    medbrains_mfa::verify_mfa_code(&state.db, s, tenant_id, user_id, code).await
}

/// Require a valid MFA code when resetting a privileged or MFA-enabled account;
/// refuse SMS-only reset for privileged accounts without MFA enrolled.
pub(crate) async fn enforce_reset_second_factor(
    state: &AppState,
    tenant_id: Uuid,
    user_id: Uuid,
    mfa_code: Option<&str>,
) -> Result<(), AppError> {
    let mut conn = medbrains_db::pool::tenant_conn(&state.db, &tenant_id).await?;
    let row: Option<(String, bool)> = sqlx::query_as(
        "SELECT role::text, mfa_enabled FROM users WHERE id = $1 AND tenant_id = $2",
    )
    .bind(user_id)
    .bind(tenant_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((role, mfa_enabled)) = row else {
        return Err(AppError::Unauthorized);
    };
    let privileged = matches!(role.as_str(), "super_admin" | "hospital_admin")
        || medbrains_mfa::mfa_required_for_role(&state.db, tenant_id, &role).await?;
    if !privileged && !mfa_enabled {
        return Ok(());
    }
    if !mfa_enabled {
        return Err(AppError::ForbiddenReason(
            "Privileged accounts without two-factor authentication cannot reset passwords by SMS \
             alone. Ask another administrator to reset your account."
                .to_owned(),
        ));
    }
    let Some(code) = mfa_code.map(str::trim).filter(|c| !c.is_empty()) else {
        return Err(AppError::ForbiddenReason(
            "Enter your authenticator or recovery code to complete password reset.".to_owned(),
        ));
    };
    if !verify_login_mfa(state, tenant_id, user_id, code).await? {
        return Err(AppError::Unauthorized);
    }
    Ok(())
}
