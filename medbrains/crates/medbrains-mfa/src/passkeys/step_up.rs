//! Challenge persistence and WebAuthn passkey step-up assertion handlers
//! (`POST /api/auth/passkeys/step-up/options` and `/step-up/verify`).

use axum::{Extension, Json, extract::State, http::HeaderMap};
use axum_extra::extract::CookieJar;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{Duration, Utc};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::{AuthMethod, Claims};
use medbrains_server_core::state::AppState;
use medbrains_server_core::step_up::{self, StepUpProof};
use rand::Rng as _;
use serde::Deserialize;
use uuid::Uuid;

use super::crypto::{
    decode_b64url, origin_and_rp_id, verify_assertion_signature, verify_authenticator_data,
    verify_client_data,
};

const CHALLENGE_TTL_MINS: i64 = 5;

#[derive(Debug, Deserialize)]
pub(super) struct StepUpVerifyRequest {
    credential_id: String,
    client_data_json: String,
    authenticator_data: String,
    signature: String,
}

#[derive(Debug, sqlx::FromRow)]
struct StoredPasskey {
    id: Uuid,
    cose_alg: i32,
    public_key_bytes: Vec<u8>,
    sign_count: i64,
}

/// Generates a 32-byte URL-safe base64 WebAuthn challenge.
fn new_challenge() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/// Stores a single-use challenge (replacing any older challenge for the same purpose).
pub(super) async fn store_challenge(
    conn: &mut sqlx::PgConnection,
    claims: &Claims,
    purpose: &str,
    origin: &str,
    rp_id: &str,
) -> Result<String, AppError> {
    let challenge = new_challenge();
    let expires_at = Utc::now() + Duration::minutes(CHALLENGE_TTL_MINS);
    sqlx::query( // allow-raw-sql: tenant-scoped passkey challenge table added in 1514_user_passkeys.sql
        "DELETE FROM user_passkey_challenges WHERE tenant_id = $1 AND user_id = $2 AND purpose = $3",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .bind(purpose)
    .execute(&mut *conn)
    .await?;
    sqlx::query( // allow-raw-sql: tenant-scoped passkey challenge table added in 1514_user_passkeys.sql
        "INSERT INTO user_passkey_challenges (tenant_id, user_id, purpose, challenge, origin, rp_id, expires_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .bind(purpose)
    .bind(&challenge)
    .bind(origin)
    .bind(rp_id)
    .bind(expires_at)
    .execute(&mut *conn)
    .await?;
    Ok(challenge)
}

/// Atomically consumes a live single-use challenge and returns `(challenge, origin, rp_id)`.
pub(super) async fn consume_challenge(
    conn: &mut sqlx::PgConnection,
    claims: &Claims,
    purpose: &str,
) -> Result<(String, String, String), AppError> {
    let row = sqlx::query_as::<_, (String, String, String)>(
        // allow-raw-sql: atomic single-use WebAuthn challenge consume
        "DELETE FROM user_passkey_challenges \
         WHERE id = ( \
             SELECT id FROM user_passkey_challenges \
             WHERE tenant_id = $1 AND user_id = $2 AND purpose = $3 AND expires_at > NOW() \
             ORDER BY created_at DESC LIMIT 1 \
         ) RETURNING challenge, origin, rp_id",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .bind(purpose)
    .fetch_optional(&mut *conn)
    .await?;
    row.ok_or_else(|| {
        AppError::ForbiddenReason("Passkey challenge expired; please try again.".to_owned())
    })
}

/// `POST /api/auth/passkeys/step-up/options` — start a biometric / passkey signing step-up.
pub(super) async fn step_up_options(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, AppError> {
    let origin_hdr = headers.get("origin").and_then(|v| v.to_str().ok());
    let (origin, rp_id) = origin_and_rp_id(origin_hdr)?;
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let creds: Vec<String> = sqlx::query_scalar(
        // allow-raw-sql: tenant-scoped passkey credential lookup
        "SELECT credential_id FROM user_passkeys \
         WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .fetch_all(&mut *tx)
    .await?;
    if creds.is_empty() {
        return Err(AppError::NotFound);
    }
    let challenge = store_challenge(&mut tx, &claims, "step_up", &origin, &rp_id).await?;
    tx.commit().await?;
    let allow: Vec<_> = creds
        .into_iter()
        .map(|id| serde_json::json!({ "id": id, "type": "public-key" }))
        .collect();
    Ok(Json(serde_json::json!({
        "challenge": challenge,
        "rpId": rp_id,
        "allowCredentials": allow,
        "userVerification": "required",
        "timeout": 60_000
    })))
}

/// `POST /api/auth/passkeys/step-up/verify` — verify passkey assertion and mint `step_up` proof.
pub(super) async fn step_up_verify(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    method: Option<Extension<AuthMethod>>,
    proof: StepUpProof,
    jar: CookieJar,
    Json(body): Json<StepUpVerifyRequest>,
) -> Result<(CookieJar, Json<serde_json::Value>), AppError> {
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let (challenge, origin, rp_id) = consume_challenge(&mut tx, &claims, "step_up").await?;
    let key = sqlx::query_as::<_, StoredPasskey>(
        // allow-raw-sql: tenant-scoped WebAuthn key verification
        "SELECT id, cose_alg, public_key_bytes, sign_count FROM user_passkeys \
         WHERE tenant_id = $1 AND user_id = $2 AND credential_id = $3 AND revoked_at IS NULL",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .bind(body.credential_id.trim())
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::ForbiddenReason("Unknown or revoked passkey.".to_owned()))?;

    let client_data = decode_b64url("client_data_json", &body.client_data_json)?;
    let auth_data = decode_b64url("authenticator_data", &body.authenticator_data)?;
    let signature = decode_b64url("signature", &body.signature)?;

    verify_client_data(&client_data, "webauthn.get", &challenge, &origin)?;
    let new_count = i64::from(verify_authenticator_data(&auth_data, &rp_id, true)?);
    if key.sign_count > 0 && new_count > 0 && new_count <= key.sign_count {
        return Err(AppError::ForbiddenReason(
            "Passkey counter anomaly detected; use password and replace this passkey.".to_owned(),
        ));
    }
    verify_assertion_signature(
        key.cose_alg,
        &key.public_key_bytes,
        &auth_data,
        &client_data,
        &signature,
    )?;

    sqlx::query(
        // allow-raw-sql: WebAuthn sign_count monotonic update
        "UPDATE user_passkeys SET sign_count = $1, last_used_at = NOW() \
         WHERE id = $2 AND tenant_id = $3",
    )
    .bind(new_count.max(key.sign_count))
    .bind(key.id)
    .bind(claims.tenant_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    step_up::issue_step_up_response(&state, &claims, method, proof, jar)
}
