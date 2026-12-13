//! Birth/death CRS 21-day overdue escalation (RBD Amendment Act 2023).

use std::time::Duration;

use chrono::NaiveDate;
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;
use crate::routes::notifications::{NewNotification, create_notification};

const PASS_INTERVAL_SECS: u64 = 3600;
const PASS_LIMIT: i64 = 500;
const RECIPIENT_LIMIT: i64 = 50;
const REGISTER_ROLES: [&str; 2] = ["hospital_admin", "mrd_officer"];

pub fn spawn(pool: PgPool) {
    tokio::spawn(async move {
        loop {
            match escalate_overdue(&pool).await {
                Ok(escalated) if escalated > 0 => {
                    tracing::warn!(
                        escalated,
                        "births/deaths escalated — not registered with CRS"
                    );
                }
                Ok(_) => {}
                Err(error) => tracing::error!(%error, "CRS registration escalation pass failed"),
            }
            tokio::time::sleep(Duration::from_secs(PASS_INTERVAL_SECS)).await;
        }
    });
}

#[derive(sqlx::FromRow)]
struct OverdueEvent {
    id: Uuid,
    tenant_id: Uuid,
    event_type: String,
    event_date: NaiveDate,
}

fn overdue_message(e: &OverdueEvent) -> String {
    let what = if e.event_type == "birth" {
        "The birth"
    } else {
        "The death"
    };
    format!(
        "{what} of {} has not been registered with CRS within 21 days. \
         The hospital is the informant; report it on the CRS portal now.",
        e.event_date.format("%d/%m/%Y")
    )
}

/// One pass: escalate every pending event past its due date.
///
/// # Errors
/// A database fault.
pub async fn escalate_overdue(pool: &PgPool) -> Result<u64, AppError> {
    let overdue = sqlx::query_as::<_, OverdueEvent>(
        "SELECT id, tenant_id, event_type, event_date FROM crs_events \
          WHERE status = 'pending' AND escalated_at IS NULL AND deleted_at IS NULL \
            AND due_on < (now() AT TIME ZONE 'Asia/Kolkata')::date \
          ORDER BY due_on LIMIT $1",
    )
    .bind(PASS_LIMIT)
    .fetch_all(pool)
    .await?;

    let mut escalated = 0u64;
    for event in overdue {
        let id = event.id;
        match escalate_one(pool, event).await {
            Ok(()) => escalated += 1,
            Err(error) => {
                tracing::error!(%error, event = %id, "CRS registration escalation failed")
            }
        }
    }
    Ok(escalated)
}

/// Escalate one overdue CRS birth/death registration in an isolated transaction with savepointed alerts.
async fn escalate_one(pool: &PgPool, event: OverdueEvent) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &event.tenant_id).await?;
    let recipients: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM users WHERE tenant_id = $1 AND is_active AND deleted_at IS NULL \
         AND role::text = ANY($2) ORDER BY id LIMIT $3",
    )
    .bind(event.tenant_id)
    .bind(&REGISTER_ROLES[..])
    .bind(RECIPIENT_LIMIT)
    .fetch_all(&mut *tx)
    .await?;
    let body = overdue_message(&event);
    for user_id in recipients {
        let mut sp = sqlx::Connection::begin(&mut *tx).await?;
        let note = NewNotification {
            user_id,
            kind: "warning",
            title: "Civil registration overdue",
            body: Some(&body),
            category: Some("Civil Registration"),
            entity_type: Some("crs_events"),
            entity_id: Some(event.id),
            action_url: Some("/mrd#crs"),
        };
        match create_notification(&mut sp, event.tenant_id, note).await {
            Ok(_) => sp.commit().await?,
            Err(error) => {
                sp.rollback().await?;
                tracing::error!(%error, event = %event.id, "CRS registration notify failed");
            }
        }
    }
    sqlx::query(
        "UPDATE crs_events SET escalated_at = now() \
          WHERE id = $1 AND tenant_id = $2 AND escalated_at IS NULL",
    )
    .bind(event.id)
    .bind(event.tenant_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}
