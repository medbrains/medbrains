//! AEAD sealing at rest for TOTP MFA secrets (#6030).

use medbrains_core::secrets::{SecretResolver, sealing};
use medbrains_server_core::error::AppError;
use uuid::Uuid;

const SEALING_KEY_NAME: &str = "MEDBRAINS_MFA_SEALING_KEY";
const DEV_SEALING_KEY: &[u8] = b"medbrains-dev-mfa-totp-sealing-key-only";
const SEALED_PREFIX: &str = "sealed:v1:";

/// Context binding a sealed TOTP secret to its exact tenant and user.
fn context(tenant_id: Uuid, user_id: Uuid) -> String {
    format!("medbrains:mfa-totp-secret:v1:{tenant_id}:{user_id}")
}

/// Encrypt a base32 TOTP secret using a resolved sealing `key`.
fn seal_with_key(
    key: &[u8],
    tenant_id: Uuid,
    user_id: Uuid,
    secret_b32: &str,
) -> Result<String, AppError> {
    let ctx = context(tenant_id, user_id);
    let env = medbrains_crypto::aead::encrypt_bytes(key, ctx.as_bytes(), secret_b32.as_bytes())
        .map_err(|e| AppError::Internal(format!("mfa secret seal: {e}")))?;
    Ok(format!("{SEALED_PREFIX}{}", hex::encode(env)))
}

/// Decrypt a stored TOTP secret using `key`, or pass through a legacy unsealed base32 value.
fn open_with_key(
    key: &[u8],
    tenant_id: Uuid,
    user_id: Uuid,
    stored: &str,
) -> Result<String, AppError> {
    let Some(encoded) = stored.strip_prefix(SEALED_PREFIX) else {
        return Ok(stored.to_owned());
    };
    let env = hex::decode(encoded).map_err(|e| AppError::Internal(format!("mfa decode: {e}")))?;
    let ctx = context(tenant_id, user_id);
    let plain = medbrains_crypto::aead::decrypt_bytes(key, ctx.as_bytes(), &env)
        .map_err(|e| AppError::Internal(format!("mfa secret unseal: {e}")))?;
    String::from_utf8(plain).map_err(|e| AppError::Internal(format!("mfa utf8: {e}")))
}

/// Encrypt a base32 TOTP secret before writing `users.mfa_secret`.
pub(crate) async fn seal_totp_secret(
    secrets: &dyn SecretResolver,
    tenant_id: Uuid,
    user_id: Uuid,
    secret_b32: &str,
) -> Result<String, AppError> {
    let key = sealing::sealing_key(secrets, SEALING_KEY_NAME, DEV_SEALING_KEY).await?;
    seal_with_key(&key, tenant_id, user_id, secret_b32)
}

/// Unseal a stored `users.mfa_secret` value, or pass through a legacy unsealed base32 secret.
pub(crate) async fn open_totp_secret(
    secrets: &dyn SecretResolver,
    tenant_id: Uuid,
    user_id: Uuid,
    stored: &str,
) -> Result<String, AppError> {
    if !stored.starts_with(SEALED_PREFIX) {
        return Ok(stored.to_owned());
    }
    let key = sealing::sealing_key(secrets, SEALING_KEY_NAME, DEV_SEALING_KEY).await?;
    open_with_key(&key, tenant_id, user_id, stored)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::{SEALED_PREFIX, open_with_key, seal_with_key};
    use uuid::Uuid;

    #[test]
    fn sealed_secret_round_trips_and_rejects_wrong_user_or_tamper() {
        let key = b"0123456789abcdef0123456789abcdef";
        let (t, u, o, raw) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            "JBSWY3DPEHPK3PXP",
        );
        let s = seal_with_key(key, t, u, raw).expect("seal");
        assert!(s.starts_with(SEALED_PREFIX) && !s.contains(raw));
        assert_eq!(open_with_key(key, t, u, &s).expect("open"), raw);
        assert!(open_with_key(key, t, o, &s).is_err());
        assert!(open_with_key(key, t, u, &format!("{s}00")).is_err());
        assert_eq!(open_with_key(key, t, u, raw).expect("legacy"), raw);
    }
}
