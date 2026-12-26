//! Configuration: one resolver for settings by path.
//!
//! The RFC's tree (RFC-HOSPITAL-OS §3.1) resolves most specific scope first.
//! K1 reads the **tenant-wide** scope only, from `tenant_settings` through
//! [`setting_in`]; the narrower scopes arrive with K3. The path syntax is already the tree's: `category/key`, and
//! deeper paths parse today (they simply find nothing until K3 stores them).

use std::fmt;

use medbrains_core::onboarding::TenantSettings;
use serde_json::Value;
use sqlx::{PgConnection, Postgres, Transaction};
use uuid::Uuid;

use crate::audit::AuditEntry;
use crate::config_schema::{
    CURRENT_SCHEMA_VERSION, build_setting_audit_payload, prepare_setting_write, upcast_value,
};
use crate::{Actor, KernelError, Tx};

/// Scopes the resolver consults today, most specific first.
pub const RESOLVED_SCOPES: [&str; 1] = ["hospital"];

/// A parsed setting path: the first segment is the category, the rest the key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConfigPath<'a> {
    pub category: &'a str,
    pub key: &'a str,
}

/// Why a path was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InvalidPath(pub String);

impl fmt::Display for InvalidPath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "invalid setting path '{}'", self.0)
    }
}

impl std::error::Error for InvalidPath {}

fn valid_segment(segment: &str) -> bool {
    !segment.is_empty()
        && segment.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-' | b'.')
        })
}

/// Parse `backup/retention_days` into category `backup`, key
/// `retention_days`. At least two segments, each lowercase ASCII letters,
/// digits, `_`, `-` or `.`; no empty segments.
pub fn parse(path: &str) -> Result<ConfigPath<'_>, InvalidPath> {
    let invalid = || InvalidPath(path.to_owned());
    let (category, key) = path.split_once('/').ok_or_else(invalid)?;
    if !valid_segment(category) || !key.split('/').all(valid_segment) {
        return Err(invalid());
    }
    Ok(ConfigPath { category, key })
}

/// The value at `path` for the unit of work's tenant, most specific scope
/// first; `None` when no scope sets it.
#[inline]
pub async fn get(tx: &mut Tx, path: &str) -> Result<Option<Value>, KernelError> {
    let parsed = parse(path).map_err(|e| KernelError::BadRequest(e.to_string()))?;
    let tenant_id = tx.actor().tenant_id;
    Ok(setting_in(tx, &tenant_id, parsed.category, parsed.key).await?)
}

/// The tenant's value for `category`/`key` in `tenant_settings`, if set.
pub async fn setting_in(
    conn: &mut PgConnection,
    tenant_id: &Uuid,
    category: &str,
    key: &str,
) -> Result<Option<Value>, sqlx::Error> {
    sqlx::query_scalar::<_, Value>(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = $2 AND key = $3 AND deleted_at IS NULL",
    )
    .bind(*tenant_id)
    .bind(category)
    .bind(key)
    .fetch_optional(conn)
    .await
}

/// List active settings for `category` and upcast object values to [`CURRENT_SCHEMA_VERSION`].
pub async fn list_category_settings(
    conn: &mut PgConnection,
    tenant_id: &Uuid,
    category: &str,
) -> Result<Vec<TenantSettings>, sqlx::Error> {
    let mut rows = sqlx::query_as::<_, TenantSettings>(
        "SELECT * FROM tenant_settings WHERE tenant_id = $1 AND category = $2 \
         AND deleted_at IS NULL ORDER BY key LIMIT 5000",
    )
    .bind(*tenant_id)
    .bind(category)
    .fetch_all(conn)
    .await?;
    for r in &mut rows {
        r.value = upcast_value(&r.value, CURRENT_SCHEMA_VERSION, &[], None);
    }
    Ok(rows)
}
/// Upsert a tenant setting under a per-key advisory lock + `FOR UPDATE` row lock
/// with additive JSONB merge, monotonic `schema_version`, and `settings.updated` audit log.
pub async fn upsert_setting_audited(
    tx: &mut Transaction<'_, Postgres>,
    actor: Actor,
    cat_key: (&str, &str),
    incoming: &Value,
    reason: Option<&str>,
) -> Result<TenantSettings, sqlx::Error> {
    let (cat, key) = cat_key;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(format!("tenant_settings:{}:{cat}:{key}", actor.tenant_id))
        .execute(&mut **tx)
        .await?;
    let before = sqlx::query_scalar::<_, Value>(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = $2 AND key = $3 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(actor.tenant_id)
    .bind(cat)
    .bind(key)
    .fetch_optional(&mut **tx)
    .await?;
    let next = prepare_setting_write(before.as_ref(), incoming, CURRENT_SCHEMA_VERSION, &[]);
    let row = sqlx::query_as::<_, TenantSettings>(
        "INSERT INTO tenant_settings (tenant_id, category, key, value) VALUES ($1, $2, $3, $4) \
         ON CONFLICT (tenant_id, category, key) DO UPDATE SET value = EXCLUDED.value, \
         updated_at = now(), deleted_at = NULL, deleted_by = NULL, delete_reason = NULL RETURNING *",
    )
    .bind(actor.tenant_id)
    .bind(cat)
    .bind(key)
    .bind(&next)
    .fetch_one(&mut **tx)
    .await?;
    let (old_v, new_v) = build_setting_audit_payload(cat, key, before.as_ref(), &row.value, reason);
    let entry = AuditEntry {
        tenant_id: actor.tenant_id,
        user_id: Some(actor.user_id),
        action: "settings.updated",
        entity_type: "tenant_setting",
        entity_id: Some(row.id),
        old_values: old_v.as_ref(),
        new_values: Some(&new_v),
        ip_address: None,
    };
    crate::audit::append(tx, &entry).await?;
    Ok(row)
}

/// Lists up to `limit` (clamped `1..=200`) active-tenant `(code, name, city, value)` settings.
pub async fn list_active_tenant_settings(
    pool: &sqlx::PgPool,
    category: &str,
    key: &str,
    limit: i64,
) -> Result<Vec<(String, String, Option<String>, Value)>, sqlx::Error> {
    let sql = "SELECT t.code, t.name, t.city, ts.value \
               FROM tenant_settings ts JOIN tenants t ON t.id = ts.tenant_id \
               WHERE ts.category = $1 AND ts.key = $2 AND ts.deleted_at IS NULL \
                 AND t.is_active = true AND t.deleted_at IS NULL \
               ORDER BY ts.updated_at DESC LIMIT $3";
    sqlx::query_as(sql)
        .bind(category)
        .bind(key)
        .bind(limit.clamp(1, 200))
        .fetch_all(pool)
        .await
}

#[cfg(test)]
mod tests {
    use super::{ConfigPath, parse};

    #[test]
    fn category_then_key() {
        assert_eq!(
            parse("discharge/tpa_required"),
            Ok(ConfigPath {
                category: "discharge",
                key: "tpa_required"
            })
        );
    }

    #[test]
    fn deeper_paths_keep_the_rest_as_the_key() {
        assert_eq!(
            parse("ward/icu-1/visiting.hours"),
            Ok(ConfigPath {
                category: "ward",
                key: "icu-1/visiting.hours"
            })
        );
    }

    #[test]
    fn refuses_paths_that_name_nothing() {
        for bad in [
            "",
            "discharge",
            "/key",
            "discharge/",
            "a//b",
            "Discharge/x",
            "a/b c",
            "a/b/",
        ] {
            assert!(parse(bad).is_err(), "{bad:?} should be refused");
        }
    }
}
