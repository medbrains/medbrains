//! Keyset-or-offset query builder for `GET /api/billing/invoices`.

use axum::http::HeaderMap;
use medbrains_core::billing::Invoice;
use medbrains_server_core::error::AppError;
use medbrains_server_core::pagination::{KeysetWindow, keyset_select_sql};
use uuid::Uuid;

use crate::ListInvoicesQuery;

/// Bind value collected in placeholder order for `list_invoices`.
pub(crate) enum InvoiceBind {
    Uuid(Uuid),
    Text(String),
}

/// Allowlisted SQL `ORDER BY` expression for `list_invoices`.
fn invoice_order_by(params: &ListInvoicesQuery) -> String {
    let dir = if params.order.as_deref() == Some("asc") {
        "ASC"
    } else {
        "DESC"
    };
    match params.sort.as_deref() {
        Some("invoice_number") => format!("invoice_number {dir}"),
        Some("status") => format!("status {dir}"),
        Some("total_amount") => format!("total_amount {dir}"),
        _ => format!("created_at {dir}, id {dir}"),
    }
}

/// Fetch total invoice count and one keyset-or-offset page plus `X-Next-Cursor` headers.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn fetch_invoices_page(
    conn: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    where_clause: &str,
    binds: &[InvoiceBind],
    visible_ids: Option<&[Uuid]>,
    bind_idx: usize,
    params: &ListInvoicesQuery,
    win: &KeysetWindow,
    chrono_keyset: bool,
) -> Result<(i64, Vec<Invoice>, HeaderMap), AppError> {
    let count_sql = format!("SELECT COUNT(*) FROM invoices WHERE {where_clause}");
    let mut cq = sqlx::query_scalar::<_, i64>(&count_sql).bind(tenant_id);
    for b in binds {
        cq = match b {
            InvoiceBind::Uuid(u) => cq.bind(*u),
            InvoiceBind::Text(s) => cq.bind(s.clone()),
        };
    }
    if let Some(ids) = visible_ids {
        cq = cq.bind(ids.to_vec());
    }
    let total = cq.fetch_one(&mut *conn).await?;

    let order_by = invoice_order_by(params);
    let data_sql = keyset_select_sql(
        "invoices",
        where_clause,
        &order_by,
        bind_idx,
        win.after.is_some(),
    );
    let mut dq = sqlx::query_as::<_, Invoice>(&data_sql).bind(tenant_id);
    for b in binds {
        dq = match b {
            InvoiceBind::Uuid(u) => dq.bind(*u),
            InvoiceBind::Text(s) => dq.bind(s.clone()),
        };
    }
    if let Some(ids) = visible_ids {
        dq = dq.bind(ids.to_vec());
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
    let mut invoices = dq.fetch_all(&mut *conn).await?;
    let headers = if chrono_keyset {
        win.finish_headers(&mut invoices, |r| (r.created_at, r.id))
    } else {
        HeaderMap::new()
    };
    Ok((total, invoices, headers))
}

#[cfg(test)]
mod tests {
    use super::invoice_order_by;
    use crate::ListInvoicesQuery;

    /// Build a blank `ListInvoicesQuery` for ordering unit tests.
    fn empty_query() -> ListInvoicesQuery {
        ListInvoicesQuery {
            page: None,
            per_page: None,
            after: None,
            status: None,
            patient_id: None,
            encounter_id: None,
            admission_id: None,
            search: None,
            service_lane: None,
            sort: None,
            order: None,
        }
    }

    /// Verify default and allowlisted invoice sort keys include stable `id` tie-breaker on chronological order.
    #[test]
    fn invoice_order_by_uses_composite_created_at_id_and_allowlisted_sorts() {
        assert_eq!(invoice_order_by(&empty_query()), "created_at DESC, id DESC");
        let mut q = empty_query();
        q.order = Some("asc".to_owned());
        assert_eq!(invoice_order_by(&q), "created_at ASC, id ASC");
        q.sort = Some("total_amount".to_owned());
        assert_eq!(invoice_order_by(&q), "total_amount ASC");
        q.sort = Some("invoice_number".to_owned());
        q.order = None;
        assert_eq!(invoice_order_by(&q), "invoice_number DESC");
        q.sort = Some("unknown_injected; DROP TABLE invoices".to_owned());
        assert_eq!(invoice_order_by(&q), "created_at DESC, id DESC");
    }
}
