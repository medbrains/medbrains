//! Bounded review-schedule calculation and handlers for document templates.

use axum::{
    Extension, Json,
    extract::{Path, State},
};
use chrono::Utc;
use medbrains_core::document::DocumentFormReviewSchedule;
use medbrains_core::permissions;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use uuid::Uuid;

use crate::documents::{CreateReviewScheduleRequest, require_permission};

/// Compute the next document review due date from `from` plus `review_cycle_months`.
fn compute_next_review_due(
    from: chrono::NaiveDate,
    review_cycle_months: i32,
) -> Result<chrono::NaiveDate, AppError> {
    if !(1..=120).contains(&review_cycle_months) {
        return Err(AppError::BadRequest(
            "review_cycle_months must be between 1 and 120".into(),
        ));
    }
    let months = u32::try_from(review_cycle_months)
        .map_err(|_| AppError::BadRequest("Invalid review_cycle_months".into()))?;
    from.checked_add_months(chrono::Months::new(months))
        .ok_or_else(|| AppError::BadRequest("review_cycle_months overflows date range".into()))
}

/// Create a periodic review schedule for a document template.
pub async fn create_review_schedule(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<CreateReviewScheduleRequest>,
) -> Result<Json<DocumentFormReviewSchedule>, AppError> {
    require_permission(&claims, permissions::documents::review::MANAGE)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let today =
        medbrains_server_core::hospital_time::tenant_local_today(&mut *tx, claims.tenant_id)
            .await?;
    let next_due = compute_next_review_due(today, body.review_cycle_months)?;

    let row = sqlx::query_as::<_, DocumentFormReviewSchedule>(
        "INSERT INTO document_form_review_schedule \
         (tenant_id, template_id, review_cycle_months, \
          next_review_due, review_status, notes) \
         VALUES ($1, $2, $3, $4, 'pending', $5) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(body.template_id)
    .bind(body.review_cycle_months)
    .bind(next_due)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

/// Mark a scheduled document form review completed and roll forward its next due date.
pub async fn mark_reviewed(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
) -> Result<Json<DocumentFormReviewSchedule>, AppError> {
    require_permission(&claims, permissions::documents::review::MANAGE)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let now = Utc::now();
    let today =
        medbrains_server_core::hospital_time::tenant_local_today(&mut *tx, claims.tenant_id)
            .await?;

    let current = sqlx::query_as::<_, DocumentFormReviewSchedule>(
        "SELECT * FROM document_form_review_schedule WHERE id = $1 AND tenant_id = $2",
    )
    .bind(id)
    .bind(claims.tenant_id)
    .fetch_one(&mut *tx)
    .await?;

    let next_due = compute_next_review_due(today, current.review_cycle_months)?;

    let row = sqlx::query_as::<_, DocumentFormReviewSchedule>(
        "UPDATE document_form_review_schedule SET \
         last_reviewed_at = $2, \
         last_reviewed_by = $3, \
         next_review_due = $4, \
         review_status = 'reviewed' \
         WHERE id = $1 AND tenant_id = $5 \
         RETURNING *",
    )
    .bind(id)
    .bind(now)
    .bind(claims.sub)
    .bind(next_due)
    .bind(claims.tenant_id)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::compute_next_review_due;
    use chrono::NaiveDate;

    #[test]
    fn rejects_out_of_range_months() {
        let base = NaiveDate::from_ymd_opt(2026, 3, 15).expect("valid date");
        assert!(compute_next_review_due(base, 0).is_err());
        assert!(compute_next_review_due(base, -1).is_err());
        assert!(compute_next_review_due(base, 121).is_err());
    }

    #[test]
    fn adds_months_safely() {
        let base = NaiveDate::from_ymd_opt(2026, 1, 31).expect("valid date");
        let due = compute_next_review_due(base, 1).expect("valid due date");
        assert_eq!(due, NaiveDate::from_ymd_opt(2026, 2, 28).expect("valid"));
    }
}
