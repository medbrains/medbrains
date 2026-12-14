//! Server-side session gates for temporary passwords and mandatory MFA enrollment (#6030).

use crate::error::AppError;

/// Endpoints allowed while a temporary password still must be changed.
const BEFORE_PASSWORD_CHANGE: [&str; 4] = [
    "/api/auth/me",
    "/api/auth/change-password",
    "/api/auth/logout",
    "/api/auth/logout-all",
];

/// Endpoints a user whose role mandates MFA may call before activating MFA.
const BEFORE_MFA_ENROLLMENT: [&str; 9] = [
    "/api/auth/me",
    "/api/auth/logout",
    "/api/auth/logout-all",
    "/api/auth/change-password",
    "/api/auth/step-up",
    "/api/auth/mfa/enroll",
    "/api/auth/mfa/activate",
    "/api/auth/passkeys/register/options",
    "/api/auth/passkeys/register/verify",
];

/// Refuse every route outside password change / MFA enrollment until gates clear.
pub(crate) fn check(must_change: bool, mfa_required: bool, path: &str) -> Result<(), AppError> {
    if must_change && !BEFORE_PASSWORD_CHANGE.contains(&path) {
        return Err(AppError::ForbiddenReason(
            "Change your temporary password to continue.".to_owned(),
        ));
    }
    if mfa_required && !BEFORE_MFA_ENROLLMENT.contains(&path) {
        return Err(AppError::ForbiddenReason(
            "Set up two-factor authentication to continue.".to_owned(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::check;

    #[test]
    fn gates_restrict_session_until_password_and_mfa_clear() {
        assert!(check(true, false, "/api/patients").is_err());
        assert!(check(true, false, "/api/auth/change-password").is_ok());
        assert!(check(false, true, "/api/patients").is_err());
        assert!(check(false, true, "/api/setup/users").is_err());
        assert!(check(false, true, "/api/auth/me").is_ok());
        assert!(check(false, true, "/api/auth/mfa/enroll").is_ok());
        assert!(check(false, true, "/api/auth/mfa/activate").is_ok());
        assert!(check(false, false, "/api/patients").is_ok());
    }
}
