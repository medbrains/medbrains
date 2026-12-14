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
/// Handles DST spring-forward (23-hour days), fall-back (25-hour days), 30-minute
/// DST zones (e.g. `Australia/Lord_Howe`), and midnight DST fall-back transitions
/// (e.g. `America/Havana`, `America/Santiago`) where `00:00` occurs twice and
/// PostgreSQL's `timestamp AT TIME ZONE` defaults to the later standard-time
/// occurrence. Filtering `timestamptz` columns by `col >= $start AND col < $end`
/// stays exact across all transitions while keeping timestamp indexes usable.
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
         ), \
         offsets(mins) AS (VALUES (0), (30), (60), (120)) \
         SELECT \
             (SELECT MIN(c) FROM ( \
                 SELECT ($2::date::timestamp AT TIME ZONE tz.name) - make_interval(mins => o.mins) AS c \
                   FROM offsets o \
              ) s WHERE (s.c AT TIME ZONE tz.name)::date = $2), \
             (SELECT MIN(c) FROM ( \
                 SELECT ($3::date::timestamp AT TIME ZONE tz.name) - make_interval(mins => o.mins) AS c \
                   FROM offsets o \
              ) e WHERE (e.c AT TIME ZONE tz.name)::date = $3) \
         FROM tz",
    )
    .bind(tenant_id)
    .bind(local_date)
    .bind(next_day)
    .fetch_one(executor)
    .await?;

    Ok(bounds)
}
