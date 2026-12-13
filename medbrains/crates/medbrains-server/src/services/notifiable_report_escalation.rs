//! Overdue notifiable-disease report escalation (IDSP / Ni-kshay TB gazette).

use std::time::Duration;

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;
use crate::routes::notifications::{NewNotification, create_notification};

const PASS_INTERVAL_SECS: u64 = 1800; // 30 minutes
const PASS_LIMIT: i64 = 500;
const RECIPIENT_LIMIT: i64 = 50;
const WORKLIST_ROLES: [&str; 3] = ["hospital_admin", "infection_control_officer", "mrd_officer"];

pub fn spawn(pool: PgPool) {
    tokio::spawn(async move {
        loop {
            match escalate_overdue(&pool).await {
                Ok(escalated) if escalated > 0 => {
                    tracing::warn!(escalated, "notifiable-disease reports escalated — overdue");
                }
                Ok(_) => {}
                Err(error) => tracing::error!(%error, "notifiable report escalation pass failed"),
            }
            tokio::time::sleep(Duration::from_secs(PASS_INTERVAL_SECS)).await;
        }
    });
}

#[derive(sqlx::FromRow)]
struct OverdueReport {
    id: Uuid,
    tenant_id: Uuid,
    disease_name: String,
    icd10_code: String,
    case_class: String,
    reporting_body: Option<String>,
    detected_by: Option<Uuid>,
}

/// What the overdue notice says, and where it opens (Ni-kshay for TB, IDSP P/L-form otherwise).
fn overdue_message(report: &OverdueReport) -> (String, &'static str) {
    let body = report.reporting_body.as_deref().unwrap_or("IDSP");
    let is_tb = matches!(
        report.icd10_code.get(..3),
        Some("A15" | "A16" | "A17" | "A18" | "A19")
    );
    if is_tb || body.to_lowercase().contains("ni-kshay") {
        return (
            format!(
                "{} ({}) has not been notified to Ni-kshay within its deadline. \
                 Non-notification of TB is an offence.",
                report.disease_name, report.icd10_code
            ),
            "/clinical-kb#nikshay",
        );
    }
    let form = if report.case_class == "confirmed" {
        "L"
    } else {
        "P"
    };
    (
        format!(
            "{} ({}) has not been reported to {body} ({form}-form) within its deadline.",
            report.disease_name, report.icd10_code
        ),
        "/clinical-kb#reports",
    )
}

/// One pass: escalate every pending report past its due time.
///
/// # Errors
/// A database fault.
pub async fn escalate_overdue(pool: &PgPool) -> Result<u64, AppError> {
    let overdue = sqlx::query_as::<_, OverdueReport>(
        "SELECT id, tenant_id, disease_name, icd10_code, case_class, reporting_body, detected_by \
           FROM notifiable_disease_reports \
          WHERE status = 'pending' AND escalated_at IS NULL \
            AND due_at IS NOT NULL AND due_at < now() \
          ORDER BY due_at LIMIT $1",
    )
    .bind(PASS_LIMIT)
    .fetch_all(pool)
    .await?;

    let mut escalated = 0u64;
    for report in overdue {
        let id = report.id;
        match escalate_one(pool, report).await {
            Ok(()) => escalated += 1,
            Err(error) => {
                tracing::error!(%error, report = %id, "notifiable report escalation failed")
            }
        }
    }
    Ok(escalated)
}

/// Escalate one overdue notifiable-disease report in an isolated transaction with savepointed alerts.
async fn escalate_one(pool: &PgPool, report: OverdueReport) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &report.tenant_id).await?;
    let mut recipients: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM users WHERE tenant_id = $1 AND is_active AND deleted_at IS NULL \
         AND role::text = ANY($2) ORDER BY id LIMIT $3",
    )
    .bind(report.tenant_id)
    .bind(&WORKLIST_ROLES[..])
    .bind(RECIPIENT_LIMIT)
    .fetch_all(&mut *tx)
    .await?;
    if let Some(clinician) = report.detected_by
        && !recipients.contains(&clinician)
    {
        recipients.push(clinician);
    }
    let (body, action_url) = overdue_message(&report);
    for user_id in recipients {
        let mut sp = sqlx::Connection::begin(&mut *tx).await?;
        let note = NewNotification {
            user_id,
            kind: "warning",
            title: "Notifiable disease report overdue",
            body: Some(&body),
            category: Some("Notifiable Disease"),
            entity_type: Some("notifiable_disease_reports"),
            entity_id: Some(report.id),
            action_url: Some(action_url),
        };
        match create_notification(&mut sp, report.tenant_id, note).await {
            Ok(_) => sp.commit().await?,
            Err(error) => {
                sp.rollback().await?;
                tracing::error!(%error, report = %report.id, "notifiable report notify failed");
            }
        }
    }
    sqlx::query(
        "UPDATE notifiable_disease_reports SET escalated_at = now() \
          WHERE id = $1 AND tenant_id = $2 AND escalated_at IS NULL",
    )
    .bind(report.id)
    .bind(report.tenant_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}
