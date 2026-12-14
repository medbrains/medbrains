use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{Executor, Postgres};
use uuid::Uuid;

use crate::error::AppError;

/// Return today's calendar date in the tenant's configured timezone (UTC if unset).
pub async fn tenant_local_today<'e, E>(executor: E, tenant_id: Uuid) -> Result<NaiveDate, AppError>
where
    E: Executor<'e, Database = Postgres>,
{
    let today = sqlx::query_scalar::<_, NaiveDate>(
        "SELECT (timezone(COALESCE((SELECT timezone FROM tenants WHERE id = $1), 'UTC'), now()))::date",
    )
    .bind(tenant_id)
    .fetch_one(executor)
    .await?;

    Ok(today)
}

/// Return the half-open UTC interval `[start, end)` spanning `local_date` in the
/// tenant's configured timezone (UTC if unset).
///
/// Filtering `timestamptz` columns by `col >= $start AND col < $end` matches the
/// hospital's local calendar day across timezones and DST transitions while keeping
/// timestamp indexes usable.
pub async fn tenant_local_day_utc_bounds<'e, E>(
    executor: E,
    tenant_id: Uuid,
    local_date: NaiveDate,
) -> Result<(DateTime<Utc>, DateTime<Utc>), AppError>
where
    E: Executor<'e, Database = Postgres>,
{
    let next_day = local_date
        .succ_opt()
        .ok_or_else(|| AppError::BadRequest("date out of range".to_owned()))?;
    let bounds = sqlx::query_as::<_, (DateTime<Utc>, DateTime<Utc>)>(
        "WITH tz AS ( \
             SELECT COALESCE((SELECT timezone FROM tenants WHERE id = $1), 'UTC') AS name \
         ) \
         SELECT ($2::date::timestamp AT TIME ZONE tz.name), \
                ($3::date::timestamp AT TIME ZONE tz.name) \
         FROM tz",
    )
    .bind(tenant_id)
    .bind(local_date)
    .bind(next_day)
    .fetch_one(executor)
    .await?;

    Ok(bounds)
}
