//! Closing OPD visits nobody ever called.
//!
//! Auto-close (`auto_close`) closes visits the doctor called in. A visit the
//! front desk registered and no doctor called in the system stayed `open`
//! forever: the queue rollover expires its queue row at day end, never the
//! visit. A hospital with auto-close on now has each such visit closed once its
//! clinic day has ended, on the hospital's own date (`tenants.timezone`), never
//! the server's: a patient waiting today is never closed under them.
//!
//! It is not the doctor's close. The visit goes to `cancelled` with
//! `close_reason = 'unseen_day_end'`, so no report counts a consultation that
//! the system has no record of; no fee is charged, no bill finalised, the
//! appointment is left as it is. Its queue row goes to `expired`, as the
//! rollover would, and an audit row names the system. A visit called or started
//! is never touched here: somebody saw that patient. Nor is one with anything
//! clinical written on it (vitals, a note, a diagnosis, a prescription, an
//! order), since those can be recorded without pressing Call: it waits for a
//! person to close it.

use medbrains_kernel as kernel;

use kernel::audit::AuditEntry;
use medbrains_server_core::error::AppError;
use medbrains_server_core::hospital_time::tenant_local_today;
use sqlx::PgPool;
use uuid::Uuid;

/// What the visit's `close_reason` says when this pass closed it.
pub const UNSEEN_REASON: &str = "unseen_day_end";

/// Close one hospital's never-called visits from days that have ended; returns
/// the visits closed.
///
/// Nothing when auto-close is off. One transaction under the hospital's tenant
/// context, at most [`crate::auto_close::MAX_PER_PASS`] visits; the rest wait
/// for the next pass. Rows another pass holds are skipped, not waited for.
pub async fn close_unseen_for_tenant(
    pool: &PgPool,
    tenant_id: Uuid,
) -> Result<Vec<Uuid>, AppError> {
    let permit = kernel::Permit::unattended(tenant_id, "OPD close unseen visits, scheduled pass");
    let mut tx = kernel::actor_tx(pool, &permit, None).await?;
    if crate::auto_close::read_minutes(&mut tx, tenant_id)
        .await?
        .is_none()
    {
        return Ok(Vec::new());
    }
    let today = tenant_local_today(&mut *tx, tenant_id).await?;
    let closed = sqlx::query_scalar!(
        r#"WITH due AS (
             SELECT e.id FROM encounters e
               JOIN opd_queues q ON q.encounter_id = e.id AND q.kind = 'primary'
                AND q.deleted_at IS NULL
              WHERE e.tenant_id = $1 AND e.deleted_at IS NULL
                AND e.encounter_type = 'opd'::encounter_type
                AND e.status = 'open'::encounter_status
                AND q.queue_date < $2 AND q.called_at IS NULL
                AND q.status IN ('waiting'::queue_status, 'expired'::queue_status)
                AND NOT EXISTS (SELECT 1 FROM (
                  SELECT encounter_id, deleted_at FROM vitals
                  UNION ALL SELECT encounter_id, deleted_at FROM consultations
                  UNION ALL SELECT encounter_id, deleted_at FROM clinical_notes
                  UNION ALL SELECT encounter_id, deleted_at FROM diagnoses
                  UNION ALL SELECT encounter_id, deleted_at FROM prescriptions
                  UNION ALL SELECT encounter_id, deleted_at FROM lab_orders
                  UNION ALL SELECT encounter_id, deleted_at FROM radiology_orders
                  UNION ALL SELECT encounter_id, deleted_at FROM procedure_orders
                ) c WHERE c.encounter_id = e.id AND c.deleted_at IS NULL)
              ORDER BY e.id LIMIT $3
              FOR UPDATE OF e SKIP LOCKED
           )
           UPDATE encounters e SET status = 'cancelled'::encounter_status,
                  close_reason = $4, updated_at = now()
             FROM due WHERE e.id = due.id
           RETURNING e.id"#,
        tenant_id,
        today,
        crate::auto_close::MAX_PER_PASS,
        UNSEEN_REASON
    )
    .fetch_all(&mut *tx)
    .await?;
    expire_queue_rows(&mut tx, tenant_id, &closed).await?;
    for encounter in &closed {
        audit_unseen(&mut tx, tenant_id, *encounter).await?;
    }
    tx.commit().await?;
    Ok(closed)
}

/// Take the closed visits' rows off the queue as the rollover would, so a
/// waiting row cannot be completed (and charged) under a closed visit.
async fn expire_queue_rows(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    encounters: &[Uuid],
) -> Result<(), AppError> {
    if encounters.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "UPDATE opd_queues SET status = 'expired'::queue_status, updated_at = now() \
         WHERE tenant_id = $1 AND encounter_id = ANY($2) AND kind = 'primary' \
           AND status = 'waiting'::queue_status",
        tenant_id,
        encounters
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// The audit row: the system closed this visit as not seen.
async fn audit_unseen(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    encounter: Uuid,
) -> Result<(), AppError> {
    let new_values = serde_json::json!({ "status": "cancelled", "close_reason": UNSEEN_REASON });
    kernel::audit::append(
        tx,
        &AuditEntry {
            tenant_id,
            user_id: None,
            action: "opd.visit.closed_unseen",
            entity_type: "encounter",
            entity_id: Some(encounter),
            old_values: None,
            new_values: Some(&new_values),
            ip_address: None,
        },
    )
    .await?;
    Ok(())
}
