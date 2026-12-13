//! Keyset-or-offset query helper for `GET /api/patients`.

use axum::http::HeaderMap;
use medbrains_core::patient::Patient;
use medbrains_server_core::error::AppError;
use medbrains_server_core::pagination::{KeysetWindow, is_chronological_keyset, keyset_select_sql};
use uuid::Uuid;

use crate::{ListPatientsQuery, search};

/// Bind value collected in placeholder order for `list_patients`.
pub(crate) enum PatientBind {
    Text(String),
    Bool(bool),
}

/// Allowlisted SQL `ORDER BY` expression for `list_patients` (ranking search matches when unsorted).
fn patient_order_by(params: &ListPatientsQuery, search_at: Option<usize>) -> String {
    let dir = if params.order.as_deref() == Some("asc") {
        "ASC"
    } else {
        "DESC"
    };
    let base = match params.sort.as_deref() {
        Some("uhid") => format!("uhid {dir}"),
        Some("name") => format!("last_name {dir}, first_name {dir}"),
        Some("phone") => format!("phone {dir}"),
        Some("category") => format!("category {dir}"),
        Some("registration_type") => format!("registration_type {dir}"),
        Some("blood_group") => format!("blood_group {dir}"),
        _ => format!("created_at {dir}, id {dir}"),
    };
    match search_at {
        Some(at) if params.sort.is_none() => format!("{}, {base}", search::rank_sql(at)),
        _ => base,
    }
}

/// Validate that `?after=` is paired with default `created_at DESC, id DESC` ordering without search.
pub(crate) fn validate_cursor_order(
    params: &ListPatientsQuery,
    has_search: bool,
) -> Result<bool, AppError> {
    let chrono_keyset =
        is_chronological_keyset(params.sort.as_deref(), params.order.as_deref(), has_search);
    if params.after.is_some() && !chrono_keyset {
        return Err(AppError::BadRequest(
            "after cursor requires default created_at desc ordering".into(),
        ));
    }
    Ok(chrono_keyset)
}

/// Fetch total patient count for `list_patients` with the same tenant/filter binds.
async fn count_patients(
    conn: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    where_clause: &str,
    visible_ids: Option<&[Uuid]>,
    binds: &[PatientBind],
) -> Result<i64, AppError> {
    let count_sql = format!("SELECT COUNT(*) FROM patients WHERE {where_clause}");
    let mut cq = sqlx::query_scalar::<_, i64>(&count_sql).bind(tenant_id);
    if let Some(ids) = visible_ids {
        cq = cq.bind(ids.to_vec());
    }
    for b in binds {
        cq = match b {
            PatientBind::Text(s) => cq.bind(s.clone()),
            PatientBind::Bool(v) => cq.bind(*v),
        };
    }
    Ok(cq.fetch_one(&mut *conn).await?)
}

/// Fetch total patient count and one keyset-or-offset page plus `X-Next-Cursor` headers.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn fetch_patients_page(
    conn: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    where_clause: &str,
    visible_ids: Option<&[Uuid]>,
    binds: &[PatientBind],
    bind_idx: usize,
    params: &ListPatientsQuery,
    search_at: Option<usize>,
    win: &KeysetWindow,
    chrono_keyset: bool,
) -> Result<(i64, Vec<Patient>, HeaderMap), AppError> {
    let total = count_patients(conn, tenant_id, where_clause, visible_ids, binds).await?;
    let order_by = patient_order_by(params, search_at);
    let data_sql = keyset_select_sql(
        "patients",
        where_clause,
        &order_by,
        bind_idx,
        win.after.is_some(),
    );
    let mut dq = sqlx::query_as::<_, Patient>(&data_sql).bind(tenant_id);
    if let Some(ids) = visible_ids {
        dq = dq.bind(ids.to_vec());
    }
    for b in binds {
        dq = match b {
            PatientBind::Text(s) => dq.bind(s.clone()),
            PatientBind::Bool(v) => dq.bind(*v),
        };
    }
    let limit = if chrono_keyset {
        win.fetch_limit
    } else {
        win.per_page
    };
    dq = match win.after {
        Some(c) => dq.bind(c.created_at).bind(c.id).bind(win.fetch_limit),
        None => dq.bind(limit).bind(win.offset),
    };
    let mut rows = dq.fetch_all(&mut *conn).await?;
    let headers = if chrono_keyset {
        win.finish_headers(&mut rows, |p| (p.created_at, p.id))
    } else {
        HeaderMap::new()
    };
    Ok((total, rows, headers))
}

#[cfg(test)]
mod tests {
    use super::{patient_order_by, validate_cursor_order};
    use crate::ListPatientsQuery;

    /// Build a blank `ListPatientsQuery` for ordering unit tests.
    fn empty_query() -> ListPatientsQuery {
        ListPatientsQuery {
            page: None,
            per_page: None,
            after: None,
            search: None,
            category: None,
            financial_class: None,
            is_vip: None,
            is_medico_legal: None,
            is_active: None,
            blood_group: None,
            registration_type: None,
            sort: None,
            order: None,
            by: None,
        }
    }

    /// Verify default chronological ordering includes stable `id` tie-breaker and ranks search when unsorted.
    #[test]
    fn patient_order_by_uses_composite_created_at_id_and_search_rank() {
        assert_eq!(
            patient_order_by(&empty_query(), None),
            "created_at DESC, id DESC"
        );
        let ranked = patient_order_by(&empty_query(), Some(2));
        assert!(ranked.ends_with(", created_at DESC, id DESC"));

        let mut q = empty_query();
        q.sort = Some("uhid".to_owned());
        q.order = Some("asc".to_owned());
        assert_eq!(patient_order_by(&q, Some(2)), "uhid ASC");

        q.sort = Some("name".to_owned());
        q.order = None;
        assert_eq!(
            patient_order_by(&q, None),
            "last_name DESC, first_name DESC"
        );
        q.after = Some("opaque-cursor".to_owned());
        assert!(validate_cursor_order(&q, false).is_err());
        let mut ok = empty_query();
        ok.after = Some("opaque-cursor".to_owned());
        assert!(validate_cursor_order(&ok, false).is_ok_and(|v| v));
        assert!(validate_cursor_order(&ok, true).is_err());
    }
}
