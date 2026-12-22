//! Configurable extra recipient email addresses for standalone backup safety alerts.
//!
//! Stores up to `MAX_ALERT_EMAILS` hospital owner / IT / medical director addresses in
//! `tenant_settings` (`category = 'backup'`, `key = 'alert_emails'`) and queues
//! `email.backup_alert` rows in `outbox_events` whenever a desktop cloud backup lands.

use std::collections::HashSet;

use axum::{Extension, Json, extract::State};
use medbrains_core::permissions;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use serde::{Deserialize, Serialize};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

const SETTINGS_CATEGORY: &str = "backup";
const SETTINGS_KEY: &str = "alert_emails";
/// Maximum number of additional backup safety alert email recipients per hospital.
pub(crate) const MAX_ALERT_EMAILS: usize = 10;

/// Request / response payload for `GET` and `PUT /api/admin/backup-alert-emails`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BackupAlertEmailsPayload {
    pub emails: Vec<String>,
}

/// Returns true if `addr` is a syntactically valid single email address with no whitespace.
pub(crate) fn is_valid_email(addr: &str) -> bool {
    if addr.len() < 5 || addr.len() > 254 || addr.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = addr.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
}

/// Trims, lowercases, deduplicates, and validates up to `MAX_ALERT_EMAILS` recipient emails.
pub(crate) fn validate_alert_emails(raw: &[String]) -> Result<Vec<String>, AppError> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(raw.len().min(MAX_ALERT_EMAILS));
    for item in raw {
        let normalized = item.trim().to_ascii_lowercase();
        if normalized.is_empty() {
            continue;
        }
        if !is_valid_email(&normalized) {
            return Err(AppError::BadRequest(format!(
                "Invalid backup alert email address: '{normalized}'"
            )));
        }
        if seen.insert(normalized.clone()) {
            out.push(normalized);
        }
        if out.len() > MAX_ALERT_EMAILS {
            return Err(AppError::BadRequest(format!(
                "At most {MAX_ALERT_EMAILS} backup alert email addresses are allowed."
            )));
        }
    }
    Ok(out)
}

/// Formats an `email.backup_alert` outbox payload confirming a synced clinic backup.
pub(crate) fn build_backup_alert_payload(
    to: &str,
    backup_name: &str,
    size_bytes: usize,
) -> serde_json::Value {
    let size_mb = format!("{:.2} MB", (size_bytes as f64) / 1_048_576.0);
    let subject = format!("MedBrains Safety Backup Confirmed: {backup_name}");
    let text = format!(
        "A standalone offline clinic safety backup synced to your hospital server.\n\
         Backup file: {backup_name}\n\
         Size: {size_mb}\n\
         View full backup logs under Admin -> Settings -> System Health -> Database backups."
    );
    let html = format!(
        "<p>A standalone offline clinic safety backup synced to your hospital server.</p>\
         <ul><li><strong>Backup file:</strong> {backup_name}</li>\
         <li><strong>Size:</strong> {size_mb}</li></ul>\
         <p>View full backup logs under <strong>Admin &rarr; Settings &rarr; System Health &rarr; Database backups</strong>.</p>"
    );
    serde_json::json!({ "to": to, "subject": subject, "text": text, "html": html })
}

/// Loads configured backup alert recipient emails for `tenant_id` inside an active transaction.
pub(crate) async fn load_alert_emails(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
) -> Result<Vec<String>, AppError> {
    let row: Option<serde_json::Value> = sqlx::query_scalar(
        // allow-raw-sql: reads tenant's own backup alert recipient list from tenant_settings
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = $2 AND key = $3 LIMIT 1",
    )
    .bind(tenant_id)
    .bind(SETTINGS_CATEGORY)
    .bind(SETTINGS_KEY)
    .fetch_optional(&mut **tx)
    .await?;
    let emails = row
        .and_then(|v| serde_json::from_value::<Vec<String>>(v).ok())
        .unwrap_or_default();
    Ok(emails)
}

/// Queues idempotent `email.backup_alert` outbox rows in one batched `UNNEST` insert.
pub(crate) async fn queue_backup_alert_emails(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    backup_name: &str,
    size_bytes: usize,
) -> Result<usize, AppError> {
    let recipients: Vec<String> = load_alert_emails(tx, tenant_id)
        .await?
        .into_iter()
        .take(MAX_ALERT_EMAILS)
        .collect();
    if recipients.is_empty() {
        return Ok(0);
    }
    let payloads: Vec<serde_json::Value> = recipients
        .iter()
        .map(|to| build_backup_alert_payload(to, backup_name, size_bytes))
        .collect();
    let idemp_keys: Vec<String> = recipients
        .iter()
        .map(|to| format!("backup_alert:{backup_name}:{to}"))
        .collect();
    sqlx::query(
        // allow-raw-sql: atomically batches email.backup_alert rows inside tenant backup tx
        "INSERT INTO outbox_events \
             (tenant_id, aggregate_type, aggregate_id, event_type, payload, idempotency_key) \
         SELECT $1, 'tenant', $1, 'email.backup_alert', p, k \
         FROM UNNEST($2::jsonb[], $3::text[]) AS t(p, k) \
         ON CONFLICT (tenant_id, event_type, idempotency_key) \
             WHERE idempotency_key IS NOT NULL DO NOTHING",
    )
    .bind(tenant_id)
    .bind(&payloads)
    .bind(&idemp_keys)
    .execute(&mut **tx)
    .await?;
    Ok(recipients.len())
}

/// `GET /api/admin/backup-alert-emails` — returns configured backup safety alert recipient emails.
pub async fn get_backup_alert_emails(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<BackupAlertEmailsPayload>, AppError> {
    let permit = medbrains_kernel::authz::permit(&claims, permissions::admin::system_state::VIEW)?;
    let mut tx = medbrains_kernel::tenant_tx(&state.db, &permit).await?;
    let emails = load_alert_emails(&mut tx, permit.tenant_id()).await?;
    tx.commit().await?;
    Ok(Json(BackupAlertEmailsPayload { emails }))
}

/// `PUT /api/admin/backup-alert-emails` — replaces configured backup safety alert recipient emails.
pub async fn update_backup_alert_emails(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<BackupAlertEmailsPayload>,
) -> Result<Json<BackupAlertEmailsPayload>, AppError> {
    let permit =
        medbrains_kernel::authz::permit(&claims, permissions::admin::system_state::MANAGE)?;
    let emails = validate_alert_emails(&body.emails)?;
    let json_val = serde_json::to_value(&emails)
        .map_err(|e| AppError::Internal(format!("serialize alert emails: {e}")))?;
    let mut tx = medbrains_kernel::tenant_tx(&state.db, &permit).await?;
    sqlx::query(
        // allow-raw-sql: upserts tenant's validated backup alert email list in tenant_settings
        "INSERT INTO tenant_settings (tenant_id, category, key, value) \
         VALUES ($1, $2, $3, $4) \
         ON CONFLICT (tenant_id, category, key) DO UPDATE \
             SET value = EXCLUDED.value, updated_at = now()",
    )
    .bind(permit.tenant_id())
    .bind(SETTINGS_CATEGORY)
    .bind(SETTINGS_KEY)
    .bind(&json_val)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(BackupAlertEmailsPayload { emails }))
}
