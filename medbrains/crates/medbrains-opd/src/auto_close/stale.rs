//! Open visits the queue already let go of: their primary row expired by an
//! earlier day's rollover, or deleted with no live row left (see the parent).

use medbrains_core::encounter::{OpdQueue, QueueStatus};
use medbrains_server_core::error::AppError;
use uuid::Uuid;

use super::CloseKind;

/// Lock open visits the queue dropped, checked in more than `minutes` ago:
/// the primary row expired on an earlier day (the rollover moved it and the
/// visit stayed open) or deleted with no live row left. A visit that still has
/// a live primary row waiting, called or in consultation is [`super::claim_due`]'s,
/// and so is anything in `claimed`. The queue rows are not changed. At most
/// `limit`; visits another pass holds are skipped.
pub(super) async fn claim_stale(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    minutes: i32,
    limit: i64,
    claimed: &[Uuid],
) -> Result<Vec<(OpdQueue, CloseKind)>, AppError> {
    let today =
        medbrains_server_core::hospital_time::tenant_local_today(&mut **tx, tenant_id).await?;
    // The visit's primary row: a live one if any, else the latest deleted one.
    let rows = sqlx::query!(
        r#"SELECT q.id AS "id!", q.tenant_id AS "tenant_id!", q.encounter_id AS "encounter_id!",
                  q.department_id AS "department_id!", q.doctor_id,
                  q.token_number AS "token_number!", q.status AS "status!: QueueStatus",
                  q.queue_date AS "queue_date!", q.called_at, q.completed_at,
                  q.created_at AS "created_at!", q.updated_at AS "updated_at!",
                  q.kind AS "kind!", q.referral_id, q.deleted_at IS NOT NULL AS "deleted!"
             FROM encounters e
             JOIN LATERAL (
               SELECT * FROM opd_queues x
                WHERE x.tenant_id = e.tenant_id AND x.encounter_id = e.id AND x.kind = 'primary'
                ORDER BY x.deleted_at IS NULL DESC, x.created_at DESC LIMIT 1
             ) q ON true
            WHERE e.tenant_id = $1 AND e.deleted_at IS NULL AND e.id <> ALL($5)
              AND e.status IN ('open'::encounter_status, 'in_progress'::encounter_status)
              AND e.created_at < now() - make_interval(mins => $2)
              AND (q.deleted_at IS NOT NULL
                   OR (q.status = 'expired'::queue_status AND q.queue_date < $3))
              AND NOT EXISTS (
                SELECT 1 FROM opd_queues a
                 WHERE a.tenant_id = e.tenant_id AND a.encounter_id = e.id
                   AND a.kind = 'primary' AND a.deleted_at IS NULL
                   AND a.status IN ('waiting'::queue_status, 'called'::queue_status,
                                    'in_consultation'::queue_status))
              AND COALESCE(q.doctor_id, e.doctor_id, e.created_by) IS NOT NULL
            ORDER BY e.id LIMIT $4
            FOR UPDATE OF e SKIP LOCKED"#,
        tenant_id,
        minutes,
        today,
        limit,
        claimed
    )
    .fetch_all(&mut **tx)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            let kind = if r.deleted {
                CloseKind::QueueDeleted
            } else {
                CloseKind::QueueExpired
            };
            let queue = OpdQueue {
                id: r.id,
                tenant_id: r.tenant_id,
                encounter_id: r.encounter_id,
                department_id: r.department_id,
                doctor_id: r.doctor_id,
                token_number: r.token_number,
                status: r.status,
                queue_date: r.queue_date,
                called_at: r.called_at,
                completed_at: r.completed_at,
                created_at: r.created_at,
                updated_at: r.updated_at,
                kind: r.kind,
                referral_id: r.referral_id,
            };
            (queue, kind)
        })
        .collect())
}
