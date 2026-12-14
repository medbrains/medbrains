//! AEAD sealing at rest for `psychometric_tests.raw_data_encrypted` (#5968).

use medbrains_core::secrets::{SecretResolver, sealing};
use medbrains_server_core::error::AppError;
use serde_json::{Value, json};
use uuid::Uuid;

const SEALING_KEY_NAME: &str = "MEDBRAINS_PSYCHOMETRIC_SEALING_KEY";
const DEV_SEALING_KEY: &[u8] = b"medbrains-dev-psychometric-sealing-key-only";
const SEALED_FIELD: &str = "sealed_v1";

/// AEAD context binding sealed psychometric raw data to `(tenant_id, patient_id)`.
fn context(tenant_id: Uuid, patient_id: Uuid) -> String {
    format!("medbrains:psychometric-raw-data:v1:{tenant_id}:{patient_id}")
}

/// Seal a JSON value using `key`; empty `{}` stays `{}` to match the column default.
fn seal_with_key(
    key: &[u8],
    tenant_id: Uuid,
    patient_id: Uuid,
    value: &Value,
) -> Result<Value, AppError> {
    if value.as_object().is_some_and(serde_json::Map::is_empty) {
        return Ok(json!({}));
    }
    let bytes = serde_json::to_vec(value)
        .map_err(|e| AppError::Internal(format!("psychometric serialize: {e}")))?;
    let ctx = context(tenant_id, patient_id);
    let env = medbrains_crypto::aead::encrypt_bytes(key, ctx.as_bytes(), &bytes)
        .map_err(|e| AppError::Internal(format!("psychometric seal: {e}")))?;
    Ok(json!({ SEALED_FIELD: hex::encode(env) }))
}

/// Open a `{ "sealed_v1": "<hex>" }` envelope, or pass through empty/legacy JSON.
fn open_with_key(
    key: &[u8],
    tenant_id: Uuid,
    patient_id: Uuid,
    stored: &Value,
) -> Result<Value, AppError> {
    let Some(hex_env) = stored.get(SEALED_FIELD).and_then(Value::as_str) else {
        return Ok(stored.clone());
    };
    let env = hex::decode(hex_env)
        .map_err(|e| AppError::Internal(format!("psychometric decode: {e}")))?;
    let ctx = context(tenant_id, patient_id);
    let plain = medbrains_crypto::aead::decrypt_bytes(key, ctx.as_bytes(), &env)
        .map_err(|e| AppError::Internal(format!("psychometric unseal: {e}")))?;
    serde_json::from_slice(&plain)
        .map_err(|e| AppError::Internal(format!("psychometric json: {e}")))
}

/// Seal optional psychometric raw data before inserting into `psychometric_tests`.
pub(crate) async fn seal_raw_data(
    secrets: &dyn SecretResolver,
    tenant_id: Uuid,
    patient_id: Uuid,
    raw: Option<&Value>,
) -> Result<Value, AppError> {
    let Some(val) = raw else {
        return Ok(json!({}));
    };
    if val.as_object().is_some_and(serde_json::Map::is_empty) {
        return Ok(json!({}));
    }
    let key = sealing::sealing_key(secrets, SEALING_KEY_NAME, DEV_SEALING_KEY).await?;
    seal_with_key(&key, tenant_id, patient_id, val)
}

/// Unseal `raw_data_encrypted` on a list of psychometric tests before returning JSON.
pub(crate) async fn open_rows(
    secrets: &dyn SecretResolver,
    tenant_id: Uuid,
    rows: &mut [medbrains_core::specialty::pmr::PsychometricTest],
) -> Result<(), AppError> {
    if !rows
        .iter()
        .any(|r| r.raw_data_encrypted.get(SEALED_FIELD).is_some())
    {
        return Ok(());
    }
    let key = sealing::sealing_key(secrets, SEALING_KEY_NAME, DEV_SEALING_KEY).await?;
    for row in rows {
        row.raw_data_encrypted =
            open_with_key(&key, tenant_id, row.patient_id, &row.raw_data_encrypted)?;
    }
    Ok(())
}

/// Insert a psychometric test with its `raw_data_encrypted` payload AEAD-sealed at rest.
pub(crate) async fn insert_sealed(
    state: &medbrains_server_core::state::AppState,
    claims: &medbrains_server_core::middleware::auth::Claims,
    body: crate::CreatePsychometricRequest,
) -> Result<axum::Json<medbrains_core::specialty::pmr::PsychometricTest>, AppError> {
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;
    let s = state.secret_resolver.as_ref();
    let sealed = seal_raw_data(
        s,
        claims.tenant_id,
        body.patient_id,
        body.raw_data_encrypted.as_ref(),
    )
    .await?;
    let mut row = sqlx::query_as::<_, medbrains_core::specialty::pmr::PsychometricTest>(
        "INSERT INTO psychometric_tests \
         (tenant_id, patient_id, test_name, raw_data_encrypted, summary_for_clinician, administered_by, notes) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(body.patient_id)
    .bind(&body.test_name)
    .bind(&sealed)
    .bind(&body.summary_for_clinician)
    .bind(claims.sub)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    row.raw_data_encrypted = body.raw_data_encrypted.unwrap_or_else(|| json!({}));
    Ok(axum::Json(row))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::{SEALED_FIELD, open_with_key, seal_with_key};
    use serde_json::json;
    use uuid::Uuid;

    #[test]
    fn psychometric_seal_round_trips_and_rejects_cross_patient_tamper() {
        let key = b"0123456789abcdef0123456789abcdef";
        let (t, p1, p2) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let plain = json!({ "iq_score": 112, "subtests": [12, 14] });
        let sealed = seal_with_key(key, t, p1, &plain).expect("seal");
        assert!(sealed.get(SEALED_FIELD).and_then(|v| v.as_str()).is_some());
        assert!(sealed.get("iq_score").is_none());
        assert_eq!(open_with_key(key, t, p1, &sealed).expect("open"), plain);
        assert!(open_with_key(key, t, p2, &sealed).is_err());
        assert_eq!(
            seal_with_key(key, t, p1, &json!({})).expect("empty"),
            json!({})
        );
    }
}
