//! WebAuthn / FIDO2 passkey enrollment and step-up verification (`/api/auth/passkeys/*`).
//!
//! Mints the exact same 5-minute Ed25519 `step_up` cookie/token as password step-up so all
//! clinical signing routes accept passkeys automatically.

mod crypto;
mod step_up;

use axum::{
    Extension, Json, Router,
    extract::{Path, State},
    http::HeaderMap,
    routing::{delete, get, post},
};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Utc};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;
use medbrains_server_core::step_up::{StepUpProof, require_step_up};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use self::crypto::{
    COSE_ALG_EDDSA, COSE_ALG_ES256, decode_b64url, extract_spki_public_key, origin_and_rp_id,
    verify_authenticator_data, verify_client_data,
};
use self::step_up::{consume_challenge, step_up_options, step_up_verify, store_challenge};

const MAX_PASSKEYS_PER_USER: i64 = 10;

/// Active passkey metadata returned to the signed-in user.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub(crate) struct PasskeySummary {
    pub id: Uuid,
    pub label: String,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Deserialize)]
struct RegisterVerifyRequest {
    label: Option<String>,
    credential_id: String,
    client_data_json: String,
    authenticator_data: String,
    public_key_spki: String,
    public_key_algorithm: i32,
}

/// Public authentication pre-flight routes (Turnstile site-key config).
pub fn public_router() -> Router<AppState> {
    Router::new().route(
        "/api/public/turnstile-config",
        get(medbrains_server_core::middleware::turnstile::config_handler),
    )
}

/// Passkey routes mounted alongside `/api/auth/step-up`.
pub(crate) fn router() -> Router<AppState> {
    Router::new()
        .route("/api/auth/passkeys", get(list_passkeys))
        .route("/api/auth/passkeys/{id}", delete(delete_passkey))
        .route(
            "/api/auth/passkeys/register/options",
            post(register_options),
        )
        .route("/api/auth/passkeys/register/verify", post(register_verify))
        .route("/api/auth/passkeys/step-up/options", post(step_up_options))
        .route("/api/auth/passkeys/step-up/verify", post(step_up_verify))
}

/// `GET /api/auth/passkeys` — list the signed-in user's active passkeys.
async fn list_passkeys(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<PasskeySummary>>, AppError> {
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let rows = sqlx::query_as::<_, PasskeySummary>(
        // allow-raw-sql: tenant-scoped passkey list (1514_user_passkeys.sql)
        "SELECT id, label, created_at, last_used_at FROM user_passkeys \
         WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL \
         ORDER BY created_at DESC",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}

/// `POST /api/auth/passkeys/register/options` — start passkey enrollment.
async fn register_options(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, AppError> {
    let origin_hdr = headers.get("origin").and_then(|v| v.to_str().ok());
    let (origin, rp_id) = origin_and_rp_id(origin_hdr)?;
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let existing: Vec<String> = sqlx::query_scalar(
        // allow-raw-sql: tenant-scoped passkey count guard
        "SELECT credential_id FROM user_passkeys \
         WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .fetch_all(&mut *tx)
    .await?;
    if i64::try_from(existing.len()).unwrap_or(MAX_PASSKEYS_PER_USER) >= MAX_PASSKEYS_PER_USER {
        return Err(AppError::BadRequest(
            "Maximum passkeys reached; remove an old passkey first.".to_owned(),
        ));
    }
    let user_row = sqlx::query_as::<_, (String, String)>(
        // allow-raw-sql: WebAuthn RP user display metadata
        "SELECT COALESCE(email, username), COALESCE(full_name, username) FROM users \
         WHERE id = $1 AND tenant_id = $2",
    )
    .bind(claims.sub)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .unwrap_or_else(|| (claims.sub.to_string(), "MedBrains Clinician".to_owned()));
    let challenge = store_challenge(&mut tx, &claims, "register", &origin, &rp_id).await?;
    tx.commit().await?;
    let user_id_b64 = URL_SAFE_NO_PAD.encode(claims.sub.as_bytes());
    let exclude: Vec<_> = existing
        .into_iter()
        .map(|id| serde_json::json!({ "id": id, "type": "public-key" }))
        .collect();
    Ok(Json(serde_json::json!({
        "challenge": challenge,
        "rp": { "id": rp_id, "name": "MedBrains" },
        "user": { "id": user_id_b64, "name": user_row.0, "displayName": user_row.1 },
        "pubKeyCredParams": [
            { "type": "public-key", "alg": COSE_ALG_ES256 },
            { "type": "public-key", "alg": COSE_ALG_EDDSA }
        ],
        "excludeCredentials": exclude,
        "authenticatorSelection": { "userVerification": "required", "residentKey": "preferred" },
        "timeout": 60_000,
        "attestation": "none"
    })))
}

/// `POST /api/auth/passkeys/register/verify` — save a verified passkey (requires step-up).
async fn register_verify(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    proof: StepUpProof,
    Json(body): Json<RegisterVerifyRequest>,
) -> Result<([(axum::http::HeaderName, String); 1], Json<PasskeySummary>), AppError> {
    require_step_up(&state, &proof, &claims)?;
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let (challenge, origin, rp_id) = consume_challenge(&mut tx, &claims, "register").await?;
    let client_data = decode_b64url("client_data_json", &body.client_data_json)?;
    let auth_data = decode_b64url("authenticator_data", &body.authenticator_data)?;
    let spki = decode_b64url("public_key_spki", &body.public_key_spki)?;

    verify_client_data(&client_data, "webauthn.create", &challenge, &origin)?;
    let sign_count = verify_authenticator_data(&auth_data, &rp_id, true)?;
    let pub_key = extract_spki_public_key(body.public_key_algorithm, &spki)?;
    let label = body
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Passkey")
        .chars()
        .take(64)
        .collect::<String>();

    let saved = sqlx::query_as::<_, PasskeySummary>( // allow-raw-sql: tenant-scoped passkey enrollment insert
        "INSERT INTO user_passkeys (tenant_id, user_id, credential_id, label, cose_alg, public_key_bytes, sign_count) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) \
         RETURNING id, label, created_at, last_used_at",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .bind(body.credential_id.trim())
    .bind(&label)
    .bind(body.public_key_algorithm)
    .bind(&pub_key)
    .bind(i64::from(sign_count))
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    let clear = medbrains_server_core::step_up::clear_step_up_header(&state.cookie_config);
    Ok((clear, Json(saved)))
}

/// `DELETE /api/auth/passkeys/{id}` — revoke one of the signed-in user's passkeys.
async fn delete_passkey(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    proof: StepUpProof,
    Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_step_up(&state, &proof, &claims)?;
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(&claims)).await?;
    let res = sqlx::query(
        // allow-raw-sql: tenant-scoped passkey soft-revocation
        "UPDATE user_passkeys SET revoked_at = NOW() \
         WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND revoked_at IS NULL",
    )
    .bind(id)
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(Json(serde_json::json!({ "status": "revoked" })))
}
