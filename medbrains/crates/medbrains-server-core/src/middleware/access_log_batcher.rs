//! Bounded micro-batch writer for HIPAA PHI read `access_log` rows (Shopify bookkeeping-after-last-byte).
//!
//! Replaces unbounded per-request `tokio::spawn` DB inserts with a single bounded MPSC
//! channel (`4,096` slots) and a background worker that flushes up to `64` rows per
//! `50 ms` grouped by `tenant_id` in one multi-row `UNNEST` `INSERT` transaction.

use std::collections::BTreeMap;
use std::sync::OnceLock;
use std::time::Duration;

use sqlx::PgPool;
use tokio::sync::mpsc;
use uuid::Uuid;

use super::access_log::AccessRow;

/// Bounded queue depth (NASA Power-of-Ten rule: zero unbounded task spawning).
const QUEUE_CAPACITY: usize = 4_096;
/// Maximum rows combined into a single flush tick.
const MAX_BATCH_SIZE: usize = 64;
/// Maximum latency before a partial batch flushes to Postgres.
const FLUSH_INTERVAL: Duration = Duration::from_millis(50);

static BATCHER: OnceLock<mpsc::Sender<AccessRow>> = OnceLock::new();

/// Enqueues an [`AccessRow`] without awaiting DB I/O (~100 ns, never blocks response bytes).
///
/// Lazily spawns the background micro-batch writer bound to `pool` on first use.
/// If the bounded queue is full or closed, falls back to a direct single-row insert
/// so HIPAA/DPDP PHI access audit records are never silently dropped.
pub fn enqueue_access_row(pool: &PgPool, row: AccessRow) {
    let tx = BATCHER.get_or_init(|| spawn_batch_worker(pool.clone()));
    if let Err(err) = tx.try_send(row) {
        let overflow = err.into_inner();
        let tenant_id = overflow.tenant_id;
        tracing::warn!(
            %tenant_id,
            module = %overflow.module,
            "access_log_batcher: queue saturated — falling back to direct insert"
        );
        let pool = pool.clone();
        tokio::spawn(async move {
            if let Err(db_err) = insert_tenant_batch(&pool, tenant_id, &[overflow]).await {
                tracing::error!(
                    error = %db_err,
                    %tenant_id,
                    "access_log_batcher: direct fallback insert failed"
                );
            }
        });
    }
}

/// Spawns the bounded background worker that micro-batches `access_log` rows into Postgres.
fn spawn_batch_worker(pool: PgPool) -> mpsc::Sender<AccessRow> {
    let (tx, mut rx) = mpsc::channel::<AccessRow>(QUEUE_CAPACITY);
    tokio::spawn(async move {
        let mut batch = Vec::with_capacity(MAX_BATCH_SIZE);
        loop {
            let Some(first) = rx.recv().await else {
                break;
            };
            batch.push(first);
            let deadline = tokio::time::Instant::now() + FLUSH_INTERVAL;
            while batch.len() < MAX_BATCH_SIZE {
                match tokio::time::timeout_at(deadline, rx.recv()).await {
                    Ok(Some(row)) => batch.push(row),
                    Ok(None) | Err(_) => break,
                }
            }
            flush_grouped(&pool, &mut batch).await;
            batch.clear();
        }
    });
    tx
}

/// Groups a batch by `tenant_id` (required for RLS isolation) and writes each tenant in 1 SQL round trip.
async fn flush_grouped(pool: &PgPool, batch: &mut Vec<AccessRow>) {
    let grouped = group_by_tenant(std::mem::take(batch));
    for (tenant_id, rows) in grouped {
        if let Err(first_err) = insert_tenant_batch(pool, tenant_id, &rows).await {
            tracing::warn!(
                error = %first_err,
                %tenant_id,
                count = rows.len(),
                "access_log_batcher: batch insert failed, retrying once after 100ms"
            );
            tokio::time::sleep(Duration::from_millis(100)).await;
            if let Err(retry_err) = insert_tenant_batch(pool, tenant_id, &rows).await {
                tracing::error!(
                    error = %retry_err,
                    %tenant_id,
                    count = rows.len(),
                    "access_log_batcher: retry batch insert failed"
                );
            }
        }
    }
}

/// Groups rows deterministically by `tenant_id` so each RLS transaction touches exactly one hospital.
#[must_use]
pub(crate) fn group_by_tenant(rows: Vec<AccessRow>) -> BTreeMap<Uuid, Vec<AccessRow>> {
    let mut map: BTreeMap<Uuid, Vec<AccessRow>> = BTreeMap::new();
    for row in rows {
        map.entry(row.tenant_id).or_default().push(row);
    }
    map
}

/// Inserts up to 64 `access_log` rows for one tenant in a single `UNNEST` statement.
async fn insert_tenant_batch(
    pool: &PgPool,
    tenant_id: Uuid,
    rows: &[AccessRow],
) -> Result<(), sqlx::Error> {
    if rows.is_empty() {
        return Ok(());
    }
    let mut tx = pool.begin().await?;
    // allow-raw-sql: tenant RLS context bootstrap for batched access_log insert.
    sqlx::query("SELECT set_config('app.tenant_id', $1, true)")
        .bind(tenant_id.to_string())
        .execute(&mut *tx)
        .await?;

    let mut user_ids = Vec::with_capacity(rows.len());
    let mut entity_types = Vec::with_capacity(rows.len());
    let mut entity_ids = Vec::with_capacity(rows.len());
    let mut patient_ids = Vec::with_capacity(rows.len());
    let mut ips = Vec::with_capacity(rows.len());
    let mut uas = Vec::with_capacity(rows.len());
    let mut modules = Vec::with_capacity(rows.len());
    let mut corr_ids = Vec::with_capacity(rows.len());
    let mut agents = Vec::with_capacity(rows.len());

    for r in rows {
        user_ids.push(r.user_id);
        entity_types.push(r.entity_type.as_str());
        entity_ids.push(r.entity_id);
        patient_ids.push(r.patient_id);
        ips.push(r.ip_address.as_deref());
        uas.push(r.user_agent.as_deref());
        modules.push(r.module.as_str());
        corr_ids.push(r.correlation_id);
        agents.push(r.acting_agent.clone());
    }

    sqlx::query(
        "INSERT INTO access_log ( \
             tenant_id, user_id, entity_type, entity_id, patient_id, action, \
             ip_address, user_agent, module, correlation_id, acting_agent \
         ) \
         SELECT $1, u, et, ei, pi, 'view', ip, ua, m, ci, aa \
         FROM UNNEST($2::uuid[], $3::text[], $4::uuid[], $5::uuid[], $6::text[], $7::text[], $8::text[], $9::uuid[], $10::jsonb[]) \
              AS t(u, et, ei, pi, ip, ua, m, ci, aa)",
    )
    .bind(tenant_id)
    .bind(&user_ids)
    .bind(&entity_types)
    .bind(&entity_ids)
    .bind(&patient_ids)
    .bind(&ips)
    .bind(&uas)
    .bind(&modules)
    .bind(&corr_ids)
    .bind(&agents)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Helper creating a dummy [`AccessRow`] for batching unit tests.
    fn dummy_row(tenant_id: Uuid, module: &str) -> AccessRow {
        AccessRow {
            tenant_id,
            user_id: Uuid::new_v4(),
            entity_type: module.to_owned(),
            entity_id: None,
            patient_id: None,
            ip_address: None,
            user_agent: None,
            module: module.to_owned(),
            correlation_id: None,
            acting_agent: None,
        }
    }

    /// Proves micro-batch grouping isolates rows strictly per tenant_id for RLS safety.
    #[test]
    fn groups_access_rows_strictly_per_tenant() {
        let t1 = Uuid::new_v4();
        let t2 = Uuid::new_v4();
        let grouped = group_by_tenant(vec![
            dummy_row(t1, "patients"),
            dummy_row(t2, "lab"),
            dummy_row(t1, "opd"),
        ]);
        assert_eq!(grouped.len(), 2);
        assert_eq!(grouped[&t1].len(), 2);
        assert_eq!(grouped[&t2].len(), 1);
    }
}
