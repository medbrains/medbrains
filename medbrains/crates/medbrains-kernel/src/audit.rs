//! Audit: one append-only, hash-chained log.
//!
//! Wraps `medbrains_db::audit::AuditLogger::log`. Verification stays with the
//! nightly job (`AuditLogger::verify_chain_for_tenant`, run from the server's
//! `audit verify-chain` command); its verdicts are read here from
//! `audit_chain_verifications`.

use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::{KernelError, Tx};

pub use medbrains_db::audit::AuditEntry;

/// Append `entry` to the tenant's chain inside the unit of work.
///
/// The tenant and actor come from the [`Tx`], not the entry: an entry naming
/// another tenant or another person is refused rather than written.
#[inline]
pub async fn audit(tx: &mut Tx, entry: &AuditEntry<'_>) -> Result<(), KernelError> {
    let actor = tx.actor();
    if entry.tenant_id != actor.tenant_id || entry.user_id.is_some_and(|u| u != actor.user_id) {
        return Err(KernelError::Forbidden);
    }
    Ok(medbrains_db::audit::AuditLogger::log(tx.transaction(), entry).await?)
}

/// Append `entry` inside a plain `sqlx` transaction (`AuditLogger::log`), for
/// code not yet on [`Tx`]. Nothing checks the entry against the transaction's
/// tenant here, so prefer [`audit`] once the caller holds a [`Tx`].
#[inline]
pub async fn append(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    entry: &AuditEntry<'_>,
) -> Result<(), sqlx::Error> {
    medbrains_db::audit::AuditLogger::log(tx, entry).await
}

/// The most recent completed chain verification for the tenant.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ChainVerdict {
    pub completed_at: Option<DateTime<Utc>>,
    pub valid: bool,
    pub rows_checked: i64,
    pub broken_at: Option<Uuid>,
}

/// Read the last verdict the nightly job wrote; `None` when the chain has
/// never been verified.
pub async fn last_verification(tx: &mut Tx) -> Result<Option<ChainVerdict>, KernelError> {
    let tenant_id = tx.actor().tenant_id;
    let row = sqlx::query_as::<_, ChainVerdict>(
        "SELECT completed_at, valid, rows_checked, broken_at \
           FROM audit_chain_verifications \
          WHERE tenant_id = $1 AND deleted_at IS NULL \
          ORDER BY started_at DESC LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(&mut **tx)
    .await?;
    Ok(row)
}

/// One bounded audit-log record returned by [`list_by_entity_type`].
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AuditRow {
    pub id: Uuid,
    pub user_id: Option<Uuid>,
    pub action: String,
    pub entity_id: Option<Uuid>,
    pub new_values: Option<serde_json::Value>,
    pub created_at: DateTime<Utc>,
}

/// Reads the newest tenant-scoped audit rows for a single `entity_type`, bounded to `1..=200`.
pub async fn list_by_entity_type(
    tx: &mut Tx,
    entity_type: &str,
    limit: i64,
) -> Result<Vec<AuditRow>, KernelError> {
    let tenant_id = tx.actor().tenant_id;
    let bounded = limit.clamp(1, 200);
    let rows = sqlx::query_as::<_, AuditRow>(
        "SELECT id, user_id, action, entity_id, new_values, created_at \
           FROM audit_log \
          WHERE tenant_id = $1 AND entity_type = $2 \
          ORDER BY created_at DESC LIMIT $3",
    )
    .bind(tenant_id)
    .bind(entity_type)
    .bind(bounded)
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows)
}

/// Re-verify the chain rows written since `since` (the hourly check). Reads
/// across the tenant's chain on `pool`, which must see its rows: the worker
/// pool, as the nightly job uses.
pub async fn verify_since(
    pool: &sqlx::PgPool,
    tenant_id: Uuid,
    since: DateTime<Utc>,
) -> Result<medbrains_db::audit::ChainVerificationResult, KernelError> {
    Ok(medbrains_db::audit::AuditLogger::verify_chain_since(pool, tenant_id, Some(since)).await?)
}
