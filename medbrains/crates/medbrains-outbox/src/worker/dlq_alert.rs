//! Dead-letter archiving and on-screen clinical safety alerting (#6016 F1).

use medbrains_core::clinical_events::ClinicalEventName;
use sqlx::PgPool;
use uuid::Uuid;

/// Target staff roles and notification metadata when a clinical event enters `outbox_dlq`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DlqAlertPlan {
    pub roles: &'static [&'static str],
    pub title: &'static str,
    pub category: &'static str,
}

const HAEMOVIGILANCE: DlqAlertPlan = DlqAlertPlan {
    roles: &[
        "blood_bank_tech",
        "quality_officer",
        "hospital_admin",
        "super_admin",
    ],
    title: "Haemovigilance event failed delivery",
    category: "blood_bank",
};
const CLINICAL: DlqAlertPlan = DlqAlertPlan {
    roles: &["quality_officer", "hospital_admin", "super_admin"],
    title: "Clinical event failed delivery",
    category: "clinical_safety",
};

/// Resolve the on-screen alert plan for `event_type`, or `None` for non-clinical events.
#[must_use]
pub fn alert_plan_for_event(event_type: &str) -> Option<DlqAlertPlan> {
    if event_type.starts_with("blood.") || event_type.starts_with("blood_bank.") {
        return Some(HAEMOVIGILANCE);
    }
    event_type
        .parse::<ClinicalEventName>()
        .ok()
        .map(|_| CLINICAL)
}

/// Archive `event_id` into `outbox_dlq`, mark `outbox_events.status = 'dlq'`,
/// and insert on-screen `notifications` for clinical/haemovigilance events.
pub async fn move_to_dlq(
    pool: &PgPool,
    event_id: Uuid,
    attempts: i32,
    error: &str,
) -> Result<Option<Uuid>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let archived = sqlx::query!(
        "WITH a AS (INSERT INTO outbox_dlq (original_event_id, tenant_id, event_type, payload, attempts, last_error) \
         SELECT id, tenant_id, event_type, payload, $2, $3 FROM outbox_events WHERE id = $1 AND status <> 'dlq' \
         RETURNING id, tenant_id, event_type), \
         m AS (UPDATE outbox_events SET status = 'dlq', dlq_at = now(), last_error = $3, claimed_at = NULL, claimed_by = NULL WHERE id = $1) \
         SELECT id, tenant_id, event_type FROM a",
        event_id, attempts, error
    )
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(ref row) = archived
        && let Some(plan) = alert_plan_for_event(&row.event_type)
    {
        let snippet: String = error.chars().take(200).collect();
        let body = format!(
            "Event `{}` dead-lettered after {attempts} attempt(s): {snippet}.",
            row.event_type
        );
        let roles: Vec<String> = plan.roles.iter().map(|r| (*r).to_owned()).collect();
        sqlx::query!(
            "INSERT INTO notifications (tenant_id, user_id, kind, title, body, category, entity_type, entity_id, action_url) \
             SELECT $1, u.id, 'error', $3, $4, $5, 'outbox_dlq', $2, '/admin/integration-hub' FROM users u \
              WHERE u.tenant_id = $1 AND u.is_active AND u.deleted_at IS NULL AND u.role::text = ANY($6) \
                AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.tenant_id = $1 AND n.user_id = u.id \
                                   AND n.entity_type = 'outbox_dlq' AND n.entity_id = $2) LIMIT 200",
            row.tenant_id, row.id, plan.title, body, plan.category, &roles
        )
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(archived.map(|r| r.id))
}
