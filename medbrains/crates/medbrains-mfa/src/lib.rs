//! TOTP multi-factor authentication (audit P0 #5).
//!
//! Enrollment: POST /auth/mfa/enroll generates a secret (stored, not
//! yet active) and returns the otpauth URI + QR PNG; POST
//! /auth/mfa/activate verifies the first code, flips `mfa_enabled`,
//! and returns one-time recovery codes (SHA-256 hashes stored).
//! Login verification lives in auth.rs — the client resubmits
//! credentials with `mfa_code` (TOTP or an unused recovery code).
//!
//! Enforcement: tenant setting `security.mfa_required_roles` (JSON
//! array of role names). /auth/me reports `mfa_enrollment_required`
//! and the frontend blocks the app until enrollment completes.

pub mod passkeys;
mod policy;
mod seal;

use axum::routing::post;
use axum::{Extension, Json, extract::State};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use totp_rs::{Algorithm, Secret, TOTP};
use uuid::Uuid;

use medbrains_server_core::{
    codes::constant_time_eq, error::AppError, lockout, middleware::auth::Claims, state::AppState,
};

const RECOVERY_CODE_COUNT: usize = 8;

pub(crate) fn build_totp(secret_b32: &str, account: &str) -> Result<TOTP, AppError> {
    let secret = Secret::Encoded(secret_b32.to_owned())
        .to_bytes()
        .map_err(|e| AppError::Internal(format!("mfa secret decode: {e:?}")))?;
    TOTP::new(
        Algorithm::SHA1,
        6,
        1,
        30,
        secret,
        Some("MedBrains".to_owned()),
        account.to_owned(),
    )
    .map_err(|e| AppError::Internal(format!("mfa totp build: {e}")))
}

fn hash_recovery_code(code: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(code.as_bytes());
    hex::encode(hasher.finalize())
}

/// The time step `code` was made for, among the ones `check_current` accepts
/// (now and one either side), or `None` when it is none of them. The step is
/// what lets a used code be refused a second time inside its window.
fn matched_step(totp: &TOTP, code: &str) -> Result<Option<i64>, AppError> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| AppError::Internal(format!("mfa time error: {e}")))?
        .as_secs();
    let current = now / totp.step;
    let step = [current.saturating_sub(1), current, current + 1]
        .into_iter()
        .find(|step| constant_time_eq(&totp.generate(step * totp.step), code));
    step.map(i64::try_from)
        .transpose()
        .map_err(|e| AppError::Internal(format!("mfa time error: {e}")))
}

/// Verify a TOTP code or consume a recovery code for `user_id`.
/// Returns Ok(false) when neither matches.
/// Check a TOTP code, or spend a recovery code.
///
/// Takes the tenant because `users` is row-level secured. Read unscoped, the
/// row is invisible and this returns false — which fails closed, so nobody
/// with MFA could log in. The write below is the dangerous half: an unscoped
/// `UPDATE` matches nothing and reports success, so a single-use recovery code
/// stays valid after it has been used.
pub async fn verify_mfa_code(
    db: &sqlx::PgPool,
    secrets: &dyn medbrains_core::secrets::SecretResolver,
    tenant_id: Uuid,
    user_id: Uuid,
    code: &str,
) -> Result<bool, AppError> {
    let mut conn = medbrains_db::pool::tenant_conn(db, &tenant_id).await?;
    let row: Option<(Option<String>, String, serde_json::Value)> = sqlx::query_as(
        "SELECT mfa_secret, username, mfa_recovery_codes FROM users \
         WHERE id = $1 AND tenant_id = $2",
    )
    .bind(user_id)
    .bind(tenant_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((Some(stored_secret), username, recovery)) = row else {
        return Ok(false);
    };

    let code = code.trim();
    let secret = seal::open_totp_secret(secrets, tenant_id, user_id, &stored_secret).await?;
    let totp = build_totp(&secret, &username)?;
    if let Some(step) = matched_step(&totp, code)? {
        // A code is good once: its step is recorded, and a code from that step
        // or an earlier one is refused. The row was read above on this scoped
        // connection, so no update means a replay, not a hidden row.
        let fresh = sqlx::query(
            "UPDATE users SET mfa_last_totp_step = $1 \
             WHERE id = $2 AND tenant_id = $3 \
               AND (mfa_last_totp_step IS NULL OR mfa_last_totp_step < $1)",
        )
        .bind(step)
        .bind(user_id)
        .bind(tenant_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
        return Ok(fresh == 1);
    }

    // Recovery code: single-use, removed on match.
    let code_hash = hash_recovery_code(code);
    let hashes: Vec<String> = serde_json::from_value(recovery).unwrap_or_default();
    if hashes.iter().any(|hash| constant_time_eq(hash, &code_hash)) {
        let remaining: Vec<&String> = hashes.iter().filter(|h| **h != code_hash).collect();
        let spent = sqlx::query(
            "UPDATE users SET mfa_recovery_codes = $1 WHERE id = $2 AND tenant_id = $3",
        )
        .bind(serde_json::json!(remaining))
        .bind(user_id)
        .bind(tenant_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();

        if spent == 0 {
            // The code matched but could not be removed, so it is still valid.
            // Refusing the login is the only honest answer: accepting it would
            // hand back a recovery code that can be used again.
            tracing::error!(%user_id, "MFA recovery code matched but could not be spent");
            return Err(AppError::Internal(
                "could not consume the recovery code — try again".to_owned(),
            ));
        }

        tracing::warn!(%user_id, "MFA recovery code consumed");
        return Ok(true);
    }

    Ok(false)
}

/// Is MFA mandated for this role by tenant policy?
pub async fn mfa_required_for_role(
    db: &sqlx::PgPool,
    tenant_id: Uuid,
    role: &str,
) -> Result<bool, AppError> {
    // Unscoped this finds nothing, and nothing means "MFA is not mandated" —
    // the permissive reading of a setting the database simply would not show.
    let mut conn = medbrains_db::pool::tenant_conn(db, &tenant_id).await?;
    let required: Option<serde_json::Value> = sqlx::query_scalar(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = 'security' AND key = 'mfa_required_roles'",
    )
    .bind(tenant_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(required
        .and_then(|v| serde_json::from_value::<Vec<String>>(v).ok())
        .is_some_and(|roles| roles.iter().any(|r| r == role)))
}

/// POST /api/auth/mfa/enroll — generate (or regenerate) a pending secret.
pub async fn enroll(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<serde_json::Value>, AppError> {
    let mut conn = medbrains_db::pool::tenant_conn(&state.db, &claims.tenant_id).await?;
    let username: String =
        sqlx::query_scalar("SELECT username FROM users WHERE id = $1 AND tenant_id = $2")
            .bind(claims.sub)
            .bind(claims.tenant_id)
            .fetch_one(&mut *conn)
            .await?;

    // 20 random bytes per RFC 4226 — totp-rs's gencode feature pulls in
    // rand; getrandom is already our entropy source elsewhere.
    let mut secret_bytes = [0u8; 20];
    getrandom::fill(&mut secret_bytes)
        .map_err(|e| AppError::Internal(format!("mfa secret gen: {e}")))?;
    let secret_b32 = Secret::Raw(secret_bytes.to_vec()).to_encoded().to_string();
    let totp = build_totp(&secret_b32, &username)?;
    let otpauth_url = totp.get_url();
    let qr_png_base64 = totp
        .get_qr_base64()
        .map_err(|e| AppError::Internal(format!("mfa qr: {e}")))?;

    let s = state.secret_resolver.as_ref();
    let sealed = seal::seal_totp_secret(s, claims.tenant_id, claims.sub, &secret_b32).await?;
    sqlx::query(
        "UPDATE users SET mfa_secret = $1 \
         WHERE id = $2 AND tenant_id = $3 AND mfa_enabled = false",
    )
    .bind(&sealed)
    .bind(claims.sub)
    .bind(claims.tenant_id)
    .execute(&mut *conn)
    .await?;

    Ok(Json(serde_json::json!({
        "secret": secret_b32,
        "otpauth_url": otpauth_url,
        "qr_png_base64": qr_png_base64,
    })))
}

#[derive(Debug, Deserialize)]
pub struct MfaCodeBody {
    pub code: String,
}

/// POST /api/auth/mfa/activate — verify the first code, enable MFA,
/// return one-time recovery codes.
pub async fn activate(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<MfaCodeBody>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row: Option<(Option<String>, String, bool)> =
        sqlx::query_as("SELECT mfa_secret, username, mfa_enabled FROM users WHERE id = $1")
            .bind(claims.sub)
            .fetch_optional(
                &mut *medbrains_db::pool::tenant_conn(&state.db, &claims.tenant_id).await?,
            )
            .await?;
    let Some((Some(stored_secret), username, enabled)) = row else {
        return Err(AppError::BadRequest("Enroll first".to_owned()));
    };
    if enabled {
        return Err(AppError::Conflict("MFA already active".to_owned()));
    }

    let s = state.secret_resolver.as_ref();
    let secret = seal::open_totp_secret(s, claims.tenant_id, claims.sub, &stored_secret).await?;
    let totp = build_totp(&secret, &username)?;
    if !totp
        .check_current(body.code.trim())
        .map_err(|e| AppError::Internal(format!("mfa time error: {e}")))?
    {
        return Err(AppError::BadRequest("Invalid code".to_owned()));
    }

    let mut codes = Vec::with_capacity(RECOVERY_CODE_COUNT);
    let mut hashes = Vec::with_capacity(RECOVERY_CODE_COUNT);
    for _ in 0..RECOVERY_CODE_COUNT {
        let mut buf = [0u8; 5];
        getrandom::fill(&mut buf)
            .map_err(|e| AppError::Internal(format!("recovery code gen: {e}")))?;
        let code = hex::encode(buf);
        hashes.push(hash_recovery_code(&code));
        codes.push(code);
    }

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    sqlx::query("UPDATE users SET mfa_enabled = true, mfa_recovery_codes = $1 WHERE id = $2")
        .bind(serde_json::json!(hashes))
        .bind(claims.sub)
        .execute(&mut *tx)
        .await?;
    medbrains_db::audit::AuditLogger::log(
        &mut tx,
        &medbrains_db::audit::AuditEntry {
            tenant_id: claims.tenant_id,
            user_id: Some(claims.sub),
            action: "mfa_enabled",
            entity_type: "user",
            entity_id: Some(claims.sub),
            old_values: None,
            new_values: None,
            ip_address: None,
        },
    )
    .await
    .map_err(AppError::from)?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({
        "status": "ok",
        "recovery_codes": codes,
    })))
}

/// POST /api/auth/mfa/disable — requires a valid current code. Wrong codes
/// count toward the account lockout.
pub async fn disable(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<MfaCodeBody>,
) -> Result<Json<serde_json::Value>, AppError> {
    // Wrong codes count against the account's lockout, as at sign-in: an open
    // session must not be a way to guess codes without limit.
    let account = (claims.sub, claims.tenant_id);
    if lockout::is_locked(&state, account).await? {
        return Err(AppError::BadRequest(
            "Account temporarily locked after repeated failed attempts. Try again later."
                .to_owned(),
        ));
    }
    if !verify_mfa_code(
        &state.db,
        state.secret_resolver.as_ref(),
        claims.tenant_id,
        claims.sub,
        &body.code,
    )
    .await?
    {
        lockout::record_failed_password(&state, account, None, "mfa_disable_failed").await?;
        return Err(AppError::BadRequest("Invalid code".to_owned()));
    }

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    sqlx::query(
        "UPDATE users SET mfa_enabled = false, mfa_secret = NULL, \
         mfa_recovery_codes = '[]'::jsonb WHERE id = $1",
    )
    .bind(claims.sub)
    .execute(&mut *tx)
    .await?;
    medbrains_db::audit::AuditLogger::log(
        &mut tx,
        &medbrains_db::audit::AuditEntry {
            tenant_id: claims.tenant_id,
            user_id: Some(claims.sub),
            action: "mfa_disabled",
            entity_type: "user",
            entity_id: Some(claims.sub),
            old_values: None,
            new_values: None,
            ip_address: None,
        },
    )
    .await
    .map_err(AppError::from)?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({ "status": "ok" })))
}

/// mfa routes.
pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/auth/mfa/enroll", post(enroll))
        .route("/api/auth/mfa/activate", post(activate))
        .route("/api/auth/mfa/disable", post(disable))
        .merge(policy::router())
        .merge(passkeys::router())
}
