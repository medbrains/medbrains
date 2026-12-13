//! Verbal/telephone order countersignature escalation (NABH medication safety).
//! Notifies the ordering doctor and their supervisor once when `countersign_due_at` passes.

use std::time::Duration;

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

const PASS_INTERVAL_SECS: u64 = 1800; // 30 minutes

/// Start the pass; the handle lets the brick-job supervisor stop it when its brick goes off.
pub fn spawn(pool: PgPool) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            match escalate_overdue(&pool).await {
                Ok(escalated) if escalated > 0 => {
                    tracing::warn!(escalated, "verbal orders escalated — countersign overdue");
                }
                Ok(_) => {}
                Err(error) => tracing::error!(%error, "verbal-order escalation pass failed"),
            }
            tokio::time::sleep(Duration::from_secs(PASS_INTERVAL_SECS)).await;
        }
    })
}

#[derive(sqlx::FromRow)]
struct OverdueOrder {
    id: Uuid,
    tenant_id: Uuid,
    doctor_id: Option<Uuid>,
    supervisor_id: Option<Uuid>,
}

/// Run one pass over overdue verbal orders, isolating each order in its own transaction
/// and returning the count of orders successfully committed.
async fn escalate_overdue(pool: &PgPool) -> Result<u64, AppError> {
    let overdue = sqlx::query_as::<_, OverdueOrder>(
        "SELECT p.id, p.tenant_id, p.doctor_id, d.supervisor_id \
         FROM prescriptions p LEFT JOIN users d ON d.id = p.doctor_id \
         WHERE p.order_mode <> 'written' AND NOT p.is_signed \
           AND p.countersign_due_at IS NOT NULL AND p.countersign_due_at < now() \
           AND p.countersign_escalated_at IS NULL \
         ORDER BY p.countersign_due_at LIMIT 500",
    )
    .fetch_all(pool)
    .await?;

    let mut escalated = 0u64;
    for order in overdue {
        let id = order.id;
        match escalate_one(pool, order).await {
            Ok(()) => escalated += 1,
            Err(error) => tracing::error!(%error, order = %id, "verbal-order escalation failed"),
        }
    }
    Ok(escalated)
}

/// Escalate one overdue verbal order in its own transaction with batched active-user alerts.
async fn escalate_one(pool: &PgPool, order: OverdueOrder) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &order.tenant_id).await?;
    let mut recipients = Vec::with_capacity(2);
    for id in [order.doctor_id, order.supervisor_id].into_iter().flatten() {
        if !recipients.contains(&id) {
            recipients.push(id);
        }
    }
    if !recipients.is_empty() {
        sqlx::query(
            "INSERT INTO notifications (tenant_id, user_id, kind, title, body, category, \
             entity_type, entity_id, action_url) \
             SELECT $1, u.id, 'verbal_order_overdue', 'Verbal order countersignature overdue', \
                    'A verbal/telephone order is past its countersignature deadline. Please countersign it now.', \
                    'clinical', 'prescriptions', $3, NULL \
               FROM users u \
              WHERE u.tenant_id = $1 AND u.id = ANY($2) AND u.is_active AND u.deleted_at IS NULL",
        )
        .bind(order.tenant_id)
        .bind(&recipients)
        .bind(order.id)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query(
        "UPDATE prescriptions SET countersign_escalated_at = now(), countersign_escalated_to = $1 \
         WHERE id = $2 AND tenant_id = $3 AND countersign_escalated_at IS NULL",
    )
    .bind(order.doctor_id)
    .bind(order.id)
    .bind(order.tenant_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}
