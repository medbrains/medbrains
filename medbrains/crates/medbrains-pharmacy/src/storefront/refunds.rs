//! Refunds for online orders: back the way the patient paid — the online
//! payment, through the hospital's payment provider, or cash at the pharmacy
//! — once. A refund is recorded the moment it is owed (a cancellation, an
//! accepted return) under a key made from its cause, so asking twice finds
//! the first; the pharmacy issues it within 24 hours (research brief §7),
//! and issuing twice does nothing more.
//!
//! The money moves through the payment-gateway and billing bricks. The
//! server installs those two calls with [`install_refund_ports`], so this
//! crate does not build either brick
//! (docs/decisions/2026-11-30-pharmacy-cluster-refunds.md).

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use axum::{
    Extension, Json,
    extract::{Path, State},
    response::{IntoResponse, Response},
};
use medbrains_core::permissions;
use medbrains_server_core::{
    error::AppError, middleware::auth::Claims, middleware::authorization::require_permission,
    state::AppState,
};
use rust_decimal::Decimal;
use serde::Serialize;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// Hours within which a refund owed is to be issued.
pub const ISSUE_WITHIN_HOURS: i64 = 24;
/// Refunds one screen lists, at most.
const LIST_LIMIT: i64 = 200;
/// The reason on every storefront refund, at the provider and on the bill.
pub const REFUND_REASON: &str = "Online pharmacy order refund";

/// An online payment to send back through the provider that took it.
#[derive(Debug, Clone, Copy)]
pub struct OnlineRefund {
    pub txn_id: Uuid,
    pub amount: Decimal,
    pub refunded_by: Uuid,
}

/// Cash paid out at the pharmacy, to be taken off the bill.
#[derive(Debug, Clone, Copy)]
pub struct CashRefund<'a> {
    pub tenant_id: Uuid,
    pub invoice_id: Uuid,
    pub amount: Decimal,
    pub reference: &'a str,
    pub refunded_by: Uuid,
}

type Boxed<'a, T, E> = Pin<Box<dyn Future<Output = Result<T, E>> + Send + 'a>>;

/// Sends an online refund in the caller's transaction: the provider's refund
/// id, or the provider's answer as the response to give (422 / 503).
pub type RefundOnline = for<'a, 't> fn(
    &'a AppState,
    &'a mut Transaction<'t, Postgres>,
    OnlineRefund,
) -> Boxed<'a, String, Response>;

/// Posts a cash refund to the bill: `Some(why)` when billing refused it.
pub type PostCashRefund = for<'a, 't> fn(
    &'a mut Transaction<'t, Postgres>,
    CashRefund<'a>,
) -> Boxed<'a, Option<String>, AppError>;

/// The money side of a refund, implemented by the payment and billing bricks.
#[derive(Debug, Clone, Copy)]
pub struct RefundPorts {
    pub online: RefundOnline,
    pub cash: PostCashRefund,
}

/// The server's ports; unset in a binary built without payments and billing.
static PORTS: OnceLock<RefundPorts> = OnceLock::new();

/// Installs the money side of refunds once, when the router is built; a
/// second call keeps the first.
pub fn install_refund_ports(ports: RefundPorts) {
    // ponytail: first install wins; there is one payment and one billing brick.
    let _ = PORTS.set(ports);
}

/// The installed ports. With none, nothing can send the money back, so the
/// refund is refused (503) and stays owed rather than marked issued.
fn ports() -> Result<&'static RefundPorts, AppError> {
    PORTS.get().ok_or_else(|| {
        AppError::ServiceUnavailable(
            "This server has no payments or billing module to issue the refund with".to_owned(),
        )
    })
}

/// Why a refund was not issued: our error, or the payment provider's answer
/// as the payment brick shapes it.
#[derive(Debug)]
pub enum IssueError {
    App(AppError),
    Provider(Box<Response>),
}

impl From<AppError> for IssueError {
    /// Our own error, answered as any handler's.
    fn from(e: AppError) -> Self {
        Self::App(e)
    }
}

impl From<sqlx::Error> for IssueError {
    /// A database fault, answered as any handler's.
    fn from(e: sqlx::Error) -> Self {
        Self::App(e.into())
    }
}

impl From<medbrains_db::pool::DbError> for IssueError {
    /// A tenant-context fault, answered as any handler's.
    fn from(e: medbrains_db::pool::DbError) -> Self {
        Self::App(e.into())
    }
}

impl IntoResponse for IssueError {
    /// Our error as `AppError` answers it; the provider's answer unchanged.
    fn into_response(self) -> Response {
        match self {
            Self::App(e) => e.into_response(),
            Self::Provider(r) => *r,
        }
    }
}

/// What a refund is owed for.
pub(crate) struct Owed {
    pub store_order_id: Uuid,
    pub store_return_id: Option<Uuid>,
    /// `cancelled` or `returned`.
    pub cause: &'static str,
    pub amount: Decimal,
}

/// The online payment's id and what is left on it, the bill, and what the
/// bill has been paid.
type Paid = (Option<Uuid>, Option<Decimal>, Option<Uuid>, Decimal);

/// Record the refund owed, once per cause: a second call finds the first.
/// Back to the online payment when the order was paid online, else in cash
/// against the bill. Nothing paid, nothing owed.
pub(crate) async fn owe(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    owed: &Owed,
) -> Result<Option<Uuid>, AppError> {
    let paid: Paid = sqlx::query_as(
        "SELECT t.id, t.amount - COALESCE(t.refund_amount, 0), \
                (SELECT ii.invoice_id FROM invoice_items ii \
                  WHERE ii.tenant_id = o.tenant_id AND ii.pharmacy_order_id = o.pharmacy_order_id \
                  LIMIT 1), \
                COALESCE((SELECT i.paid_amount FROM invoices i WHERE i.tenant_id = o.tenant_id \
                    AND i.id = (SELECT ii.invoice_id FROM invoice_items ii \
                                 WHERE ii.tenant_id = o.tenant_id \
                                   AND ii.pharmacy_order_id = o.pharmacy_order_id LIMIT 1)), 0) \
           FROM pharmacy_store_orders o \
           LEFT JOIN payment_gateway_transactions t ON t.id = o.payment_txn_id \
                AND t.status IN ('captured', 'refunded') \
          WHERE o.id = $1 AND o.tenant_id = $2",
    )
    .bind(owed.store_order_id)
    .bind(tenant_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(AppError::NotFound)?;
    let (txn, online_left, invoice, invoice_paid) = paid;
    let (method, cap) = match (txn, online_left) {
        (Some(_), Some(left)) => ("online", left),
        _ => ("cash", invoice_paid),
    };
    let amount = owed.amount.min(cap).round_dp(2);
    if amount <= Decimal::ZERO {
        return Ok(None);
    }
    let key = format!(
        "{}:{}:{}",
        owed.cause,
        owed.store_order_id,
        owed.store_return_id
            .map_or_else(String::new, |r| r.to_string())
    );
    sqlx::query(
        "INSERT INTO pharmacy_store_refunds \
           (tenant_id, store_order_id, store_return_id, cause, amount, method, payment_txn_id, \
            invoice_id, idempotency_key, due_by) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + make_interval(hours => $10)) \
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING",
    )
    .bind(tenant_id)
    .bind(owed.store_order_id)
    .bind(owed.store_return_id)
    .bind(owed.cause)
    .bind(amount)
    .bind(method)
    .bind(if method == "online" { txn } else { None })
    .bind(invoice)
    .bind(&key)
    .bind(i32::try_from(ISSUE_WITHIN_HOURS).unwrap_or(i32::MAX))
    .execute(&mut **tx)
    .await?;
    Ok(sqlx::query_scalar(
        "SELECT id FROM pharmacy_store_refunds WHERE tenant_id = $1 AND idempotency_key = $2",
    )
    .bind(tenant_id)
    .bind(&key)
    .fetch_optional(&mut **tx)
    .await?)
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct StoreRefund {
    pub id: Uuid,
    pub store_order_id: Uuid,
    pub cause: String,
    pub amount: Decimal,
    pub method: String,
    pub status: String,
    pub due_by: chrono::DateTime<chrono::Utc>,
    pub refund_reference: Option<String>,
    pub issued_at: Option<chrono::DateTime<chrono::Utc>>,
    pub patient_id: Uuid,
}

const REFUND_SELECT: &str = "SELECT r.id, r.store_order_id, r.cause, r.amount, r.method, \
        r.status, r.due_by, r.refund_reference, r.issued_at, o.patient_id \
   FROM pharmacy_store_refunds r \
   JOIN pharmacy_store_orders o ON o.id = r.store_order_id AND o.tenant_id = r.tenant_id \
  WHERE r.tenant_id = $1 AND r.deleted_at IS NULL";

/// `GET /api/pharmacy/storefront/refunds` — refunds owed first, oldest due
/// first, then the latest issued.
pub async fn list(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<StoreRefund>>, AppError> {
    require_permission(&claims, permissions::pharmacy::storefront::RETURNS)?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let rows = sqlx::query_as::<_, StoreRefund>(&format!(
        "{REFUND_SELECT} ORDER BY r.status = 'pending' DESC, \
           CASE WHEN r.status = 'pending' THEN r.due_by END, r.issued_at DESC LIMIT $2"
    ))
    .bind(claims.tenant_id)
    .bind(LIST_LIMIT)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(rows))
}

#[derive(sqlx::FromRow)]
struct Owing {
    status: String,
    method: String,
    amount: Decimal,
    payment_txn_id: Option<Uuid>,
    invoice_id: Option<Uuid>,
}

/// `POST /api/pharmacy/storefront/refunds/{id}/issue` — send the money back:
/// through the payment provider for an online payment, or as cash paid out
/// against the bill. Issuing an issued refund returns it unchanged. A provider
/// that cannot refund or does not answer says so (422 / 503), as at billing.
pub async fn issue(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
) -> Result<Json<StoreRefund>, IssueError> {
    require_permission(&claims, permissions::pharmacy::storefront::RETURNS)?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let Owing {
        status,
        method,
        amount,
        payment_txn_id: txn,
        invoice_id: invoice,
    } = sqlx::query_as::<_, Owing>(
        "SELECT status, method, amount, payment_txn_id, invoice_id FROM pharmacy_store_refunds \
          WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError::NotFound)?;
    if status == "pending" {
        let reference = match (method.as_str(), txn) {
            ("online", Some(txn_id)) => {
                let refund = OnlineRefund {
                    txn_id,
                    amount,
                    refunded_by: claims.sub,
                };
                (ports()?.online)(&state, &mut tx, refund)
                    .await
                    .map_err(|r| IssueError::Provider(Box::new(r)))?
            }
            _ => cash_refund(&mut tx, &claims, id, amount, invoice).await?,
        };
        sqlx::query(
            "UPDATE pharmacy_store_refunds \
                SET status = 'issued', refund_reference = $3, issued_by = $4, issued_at = now() \
              WHERE id = $1 AND tenant_id = $2",
        )
        .bind(id)
        .bind(claims.tenant_id)
        .bind(&reference)
        .bind(claims.sub)
        .execute(&mut *tx)
        .await?;
    }
    let row = sqlx::query_as::<_, StoreRefund>(&format!("{REFUND_SELECT} AND r.id = $2"))
        .bind(claims.tenant_id)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(row))
}

/// Cash paid out at the pharmacy, taken off the bill through billing's
/// refund posting. With no bill, the reference alone records it.
async fn cash_refund(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    id: Uuid,
    amount: Decimal,
    invoice: Option<Uuid>,
) -> Result<String, AppError> {
    let reference = format!("STORE-RF-{}", &id.simple().to_string()[..12]);
    if let Some(invoice_id) = invoice {
        let cash = CashRefund {
            tenant_id: claims.tenant_id,
            invoice_id,
            amount,
            reference: &reference,
            refunded_by: claims.sub,
        };
        if let Some(why) = (ports()?.cash)(tx, cash).await? {
            return Err(AppError::Conflict(why));
        }
    }
    Ok(reference)
}
