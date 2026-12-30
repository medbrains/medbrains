//! Default `tenant_settings` seeded during self-serve clinic onboarding.
//!
//! When a `standalone_clinic` registers via `POST /api/onboarding/init`, this
//! module enables EasyBook public booking immediately and stores any validated
//! regional country pack and clinical specialty system chosen at sign-up.

use medbrains_core::country_packs::PackRegistry;
use medbrains_server_core::error::AppError;
use serde_json::Value;
use uuid::Uuid;

use crate::{InitRequest, email_verification};

/// Supported clinical medical systems accepted during clinic sign-up.
const ALLOWED_SPECIALTY_SYSTEMS: &[&str] = &[
    "allopathy",
    "ayurveda",
    "siddha",
    "homeopathy",
    "unani",
    "dental",
    "pediatrics",
    "obgyn",
];

/// One `(category, key, value)` row to seed into `tenant_settings`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DefaultSetting {
    pub category: &'static str,
    pub key: &'static str,
    pub value: Value,
}

/// Normalizes an optional ISO 3166-1 alpha-2 country code against the built-in pack registry.
pub fn normalize_country_code(raw: Option<&str>) -> Option<&'static str> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    PackRegistry::new().get(trimmed).map(|pack| pack.code)
}

/// Normalizes an optional clinical specialty system against the supported allowlist.
pub fn normalize_specialty_system(raw: Option<&str>) -> Option<&'static str> {
    let trimmed = raw?.trim();
    ALLOWED_SPECIALTY_SYSTEMS
        .iter()
        .copied()
        .find(|allowed| allowed.eq_ignore_ascii_case(trimmed))
}

/// Computes the default `tenant_settings` entries for a newly onboarded tenant.
pub fn build_default_settings(
    hospital_type: &str,
    country_code: Option<&str>,
    specialty_system: Option<&str>,
) -> Vec<DefaultSetting> {
    let mut rows = Vec::with_capacity(3);
    if hospital_type == "standalone_clinic" {
        rows.push(DefaultSetting {
            category: "appointments",
            key: "public_booking_enabled",
            value: Value::Bool(true),
        });
    }
    if let Some(code) = normalize_country_code(country_code) {
        rows.push(DefaultSetting {
            category: "regional",
            key: "country_code",
            value: Value::String(code.to_owned()),
        });
    }
    if let Some(system) = normalize_specialty_system(specialty_system) {
        rows.push(DefaultSetting {
            category: "clinical",
            key: "specialty_system",
            value: Value::String(system.to_owned()),
        });
    }
    rows
}

/// Derives the public HTTPS origin used for email verification links.
pub fn verification_origin(headers: &axum::http::HeaderMap) -> String {
    headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(axum::http::header::HOST))
        .and_then(|v| v.to_str().ok())
        .map_or_else(
            || "https://localhost".to_owned(),
            |host| format!("https://{}", host.split(':').next().unwrap_or(host)),
        )
}

/// Seeds clinic defaults, issues the advisory verification email, and records onboarding progress.
pub async fn finalize_tenant_init(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    headers: &axum::http::HeaderMap,
    body: &InitRequest,
) -> Result<(), AppError> {
    apply(
        tx,
        tenant_id,
        &body.hospital_type,
        body.country_code.as_deref(),
        body.specialty_system.as_deref(),
    )
    .await?;
    let verify_base = verification_origin(headers);
    email_verification::issue(tx, tenant_id, user_id, &body.admin_email, &verify_base).await?;
    sqlx::query(
        "INSERT INTO onboarding_progress (tenant_id, current_step, completed_steps) \
         VALUES ($1, 2, '[1]')",
    )
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Persists all computed onboarding default settings in a single batched upsert.
pub async fn apply(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    hospital_type: &str,
    country_code: Option<&str>,
    specialty_system: Option<&str>,
) -> Result<(), AppError> {
    let rows = build_default_settings(hospital_type, country_code, specialty_system);
    if rows.is_empty() {
        return Ok(());
    }
    let categories: Vec<&str> = rows.iter().map(|r| r.category).collect();
    let keys: Vec<&str> = rows.iter().map(|r| r.key).collect();
    let values: Vec<Value> = rows.into_iter().map(|r| r.value).collect();

    sqlx::query(
        "INSERT INTO tenant_settings (tenant_id, category, key, value) \
         SELECT $1, c, k, v \
         FROM UNNEST($2::text[], $3::text[], $4::jsonb[]) AS t(c, k, v) \
         ON CONFLICT (tenant_id, category, key) \
         DO UPDATE SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, value = EXCLUDED.value",
    )
    .bind(tenant_id)
    .bind(&categories)
    .bind(&keys)
    .bind(&values)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Verifies `standalone_clinic` enables public booking and normalizes country + specialty.
    #[test]
    fn standalone_clinic_enables_easybook_and_normalizes_packs() {
        let settings = build_default_settings("standalone_clinic", Some(" lk "), Some("Ayurveda"));
        assert_eq!(settings.len(), 3);
        assert_eq!(settings[0].category, "appointments");
        assert_eq!(settings[0].key, "public_booking_enabled");
        assert_eq!(settings[0].value, Value::Bool(true));
        assert_eq!(settings[1].key, "country_code");
        assert_eq!(settings[1].value, Value::String("LK".to_owned()));
        assert_eq!(settings[2].key, "specialty_system");
        assert_eq!(settings[2].value, Value::String("ayurveda".to_owned()));
    }

    /// Verifies non-clinic hospitals do not auto-enable public booking and ignore unknown values.
    #[test]
    fn general_hospital_skips_auto_public_booking_and_ignores_unknowns() {
        let settings =
            build_default_settings("general_hospital", Some("ZZ"), Some("unknown_system"));
        assert!(settings.is_empty());
    }

    /// Verifies Siddha and UAE pack inputs normalize cleanly for multi-country clinics.
    #[test]
    fn supports_siddha_and_registered_country_packs() {
        assert_eq!(normalize_country_code(Some("ae")), Some("AE"));
        assert_eq!(normalize_specialty_system(Some("SIDDHA")), Some("siddha"));
        assert_eq!(normalize_country_code(Some("")), None);
        assert_eq!(normalize_specialty_system(None), None);
    }

    /// Verifies verification origin prefers forwarded host and strips port numbers.
    #[test]
    fn verification_origin_uses_forwarded_host_without_port() {
        let mut headers = axum::http::HeaderMap::new();
        if let Ok(val) = "api.docta.lk:8443".parse() {
            headers.insert("x-forwarded-host", val);
        }
        assert_eq!(verification_origin(&headers), "https://api.docta.lk");
        assert_eq!(
            verification_origin(&axum::http::HeaderMap::new()),
            "https://localhost"
        );
    }
}
