//! Verbal/telephone order countersignature escalation (NABH medication safety).
//! Notifies the ordering doctor and their supervisor once when `countersign_due_at` passes.

use std::time::Duration;

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;
use crate::routes::notifications::{NewNotification, create_notification};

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

/// Escalate one overdue verbal order in an isolated transaction with savepoint-isolated alerts.
async fn escalate_one(pool: &PgPool, order: OverdueOrder) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &order.tenant_id).await?;
    let mut recipients = Vec::with_capacity(2);
    for id in [order.doctor_id, order.supervisor_id].into_iter().flatten() {
        if !recipients.contains(&id) {
            recipients.push(id);
        }
    }
    for user_id in recipients {
        let mut sp = sqlx::Connection::begin(&mut *tx).await?;
        let note = NewNotification {
            user_id,
            kind: "verbal_order_overdue",
            title: "Verbal order countersignature overdue",
            body: Some(
                "A verbal/telephone order is past its countersignature deadline. Please countersign it now.",
            ),
            category: Some("clinical"),
            entity_type: Some("prescriptions"),
            entity_id: Some(order.id),
            action_url: None,
        };
        match create_notification(&mut sp, order.tenant_id, note).await {
            Ok(_) => sp.commit().await?,
            Err(error) => {
                sp.rollback().await?;
                tracing::error!(%error, order = %order.id, "verbal-order overdue notify failed");
            }
        }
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
