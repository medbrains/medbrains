//! Recurring quality audit scheduling with bounded date-range validation.

use axum::{Extension, Json, extract::State};
use medbrains_core::permissions;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};

use crate::{ScheduleAuditsRequest, generate_number, require_permission};

/// Maximum number of audits created in a single bulk schedule request.
const MAX_SCHEDULED_AUDITS: usize = 366;

/// Compute recurring audit dates between `start` and `end` (inclusive).
fn compute_audit_dates(
    start: chrono::NaiveDate,
    end: chrono::NaiveDate,
    frequency_days: i32,
) -> Result<Vec<chrono::NaiveDate>, AppError> {
    if !(1..=365).contains(&frequency_days) {
        return Err(AppError::BadRequest(
            "frequency_days must be between 1 and 365".into(),
        ));
    }
    if start > end {
        return Err(AppError::BadRequest(
            "start_date must be on or before end_date".into(),
        ));
    }

    let step = chrono::Days::new(u64::try_from(frequency_days).unwrap_or(1));
    let mut dates = Vec::new();
    let mut current = start;

    while current <= end {
        if dates.len() >= MAX_SCHEDULED_AUDITS {
            return Err(AppError::BadRequest(format!(
                "Cannot schedule more than {MAX_SCHEDULED_AUDITS} audits in a single request"
            )));
        }
        dates.push(current);
        let Some(next) = current.checked_add_days(step) else {
            break;
        };
        current = next;
    }

    Ok(dates)
}

/// Schedule recurring quality audits across a date range.
pub async fn schedule_audits(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<ScheduleAuditsRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_permission(&claims, permissions::quality::audits::CREATE)?;

    let start = chrono::NaiveDate::parse_from_str(&body.start_date, "%Y-%m-%d").map_err(|_| {
        AppError::BadRequest("Invalid start_date format, expected YYYY-MM-DD".into())
    })?;
    let end = chrono::NaiveDate::parse_from_str(&body.end_date, "%Y-%m-%d")
        .map_err(|_| AppError::BadRequest("Invalid end_date format, expected YYYY-MM-DD".into()))?;
    let dates = compute_audit_dates(start, end, body.frequency_days)?;

    let prefix = body.title_prefix.as_deref().unwrap_or("Scheduled Audit");

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let mut audit_numbers = Vec::with_capacity(dates.len());
    let mut titles = Vec::with_capacity(dates.len());
    for &current in &dates {
        let audit_number = generate_number(&mut tx, &claims.tenant_id, "AUDIT", "AUD").await?;
        audit_numbers.push(audit_number);
        titles.push(format!("{prefix} - {current}"));
    }

    sqlx::query(
        "INSERT INTO quality_audits \
         (tenant_id, audit_number, audit_type, title, department_id, \
          auditor_id, audit_date, status) \
         SELECT $1, u.audit_number, $2, u.title, $3, $4, u.audit_date, 'scheduled' \
         FROM UNNEST($5::text[], $6::text[], $7::date[]) AS u(audit_number, title, audit_date)",
    )
    .bind(claims.tenant_id)
    .bind(&body.audit_type)
    .bind(body.department_id)
    .bind(claims.sub)
    .bind(&audit_numbers)
    .bind(&titles)
    .bind(&dates)
    .execute(&mut *tx)
    .await?;

    let created = i32::try_from(dates.len()).unwrap_or(i32::MAX);

    tx.commit().await?;
    Ok(Json(serde_json::json!({"audits_scheduled": created})))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::compute_audit_dates;
    use chrono::NaiveDate;

    #[test]
    fn compute_audit_dates_rejects_non_positive_frequency() {
        let start = NaiveDate::from_ymd_opt(2026, 1, 1).expect("valid date");
        let end = NaiveDate::from_ymd_opt(2026, 1, 31).expect("valid date");
        assert!(compute_audit_dates(start, end, 0).is_err());
        assert!(compute_audit_dates(start, end, -7).is_err());
        assert!(compute_audit_dates(start, end, 366).is_err());
    }

    #[test]
    fn compute_audit_dates_rejects_inverted_range_and_excessive_count() {
        let start = NaiveDate::from_ymd_opt(2026, 2, 1).expect("valid date");
        let end = NaiveDate::from_ymd_opt(2026, 1, 1).expect("valid date");
        assert!(compute_audit_dates(start, end, 7).is_err());

        let long_start = NaiveDate::from_ymd_opt(2026, 1, 1).expect("valid date");
        let long_end = NaiveDate::from_ymd_opt(2028, 1, 1).expect("valid date");
        assert!(compute_audit_dates(long_start, long_end, 1).is_err());
    }

    #[test]
    fn compute_audit_dates_generates_expected_schedule() {
        let start = NaiveDate::from_ymd_opt(2026, 1, 1).expect("valid date");
        let end = NaiveDate::from_ymd_opt(2026, 1, 15).expect("valid date");
        let dates = compute_audit_dates(start, end, 7).expect("valid schedule");
        assert_eq!(
            dates,
            vec![
                NaiveDate::from_ymd_opt(2026, 1, 1).expect("valid date"),
                NaiveDate::from_ymd_opt(2026, 1, 8).expect("valid date"),
                NaiveDate::from_ymd_opt(2026, 1, 15).expect("valid date"),
            ]
        );
    }
}
