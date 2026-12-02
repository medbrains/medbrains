//! Which day an OPD queue read covers: the day asked for, or (`earlier_open`)
//! the visits from before it nobody finished. The queue showed one day, so at
//! the first hospital every visit left open dropped off every list: 99 of 99.

use chrono::NaiveDate;
use medbrains_server_core::error::AppError;
use medbrains_server_core::hospital_time::tenant_local_today;
use medbrains_server_core::middleware::auth::Claims;

use crate::ListQueueQuery;

/// The day the read is about (`params.date`, else the hospital's today) and its
/// `WHERE` predicate against `$2` (that day): the day itself, or with
/// `earlier_open` every still-open visit dated before it.
pub(crate) async fn queue_day(
    conn: &mut sqlx::PgConnection,
    claims: &Claims,
    params: &ListQueueQuery,
) -> Result<(NaiveDate, String), AppError> {
    let day = match params.date {
        Some(date) => date,
        None => tenant_local_today(conn, claims.tenant_id).await?,
    };
    let condition = if params.earlier_open == Some(true) {
        "q.queue_date < $2 AND q.status IN ('waiting', 'called', 'in_consultation')".to_owned()
    } else {
        "q.queue_date = $2".to_owned()
    };
    Ok((day, condition))
}
