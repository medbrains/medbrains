//! The pharmacy storefront's refunds send money back through the
//! payment-gateway and billing bricks. The calls are wired here, where all
//! three are linked, so pharmacy builds without either
//! (docs/decisions/2026-11-30-pharmacy-cluster-refunds.md).

use std::future::Future;
use std::pin::Pin;

use axum::response::{IntoResponse, Response};
use medbrains_billing::posting::{self, PostRefund, Posted};
use medbrains_payment_gateway::refund::{self, Refund};
use medbrains_pharmacy::storefront::refunds::{
    CashRefund, OnlineRefund, REFUND_REASON, RefundPorts,
};
use medbrains_server_core::error::AppError;
use medbrains_server_core::state::AppState;
use sqlx::{Postgres, Transaction};

/// What [`crate::install_all`] installs into the storefront's refunds.
pub(super) const PORTS: RefundPorts = RefundPorts { online, cash };

/// An online refund through the payment brick's exactly-once refund; a
/// provider's refusal or silence becomes the response it has always given.
fn online<'a, 't>(
    state: &'a AppState,
    tx: &'a mut Transaction<'t, Postgres>,
    r: OnlineRefund,
) -> Pin<Box<dyn Future<Output = Result<String, Response>> + Send + 'a>> {
    Box::pin(async move {
        refund::refund_payment(state, tx, &to_gateway(r))
            .await
            .map_err(IntoResponse::into_response)
    })
}

/// The payment brick's refund for a storefront one: the amount owed, the
/// storefront's reason, who issued it.
const fn to_gateway(r: OnlineRefund) -> Refund<'static> {
    Refund {
        txn_id: r.txn_id,
        amount: Some(r.amount),
        reason: REFUND_REASON,
        refunded_by: Some(r.refunded_by),
    }
}

/// A cash refund through billing's refund posting; `Some(why)` when billing
/// refused it.
fn cash<'a, 't>(
    tx: &'a mut Transaction<'t, Postgres>,
    c: CashRefund<'a>,
) -> Pin<Box<dyn Future<Output = Result<Option<String>, AppError>> + Send + 'a>> {
    Box::pin(async move {
        Ok(match posting::post_refund(tx, &to_posting(c)).await? {
            Posted::Done(_) => None,
            Posted::Refused(why) => Some(why),
        })
    })
}

/// Billing's refund posting for cash paid out at the pharmacy.
const fn to_posting(c: CashRefund<'_>) -> PostRefund<'_> {
    PostRefund {
        tenant_id: c.tenant_id,
        invoice_id: c.invoice_id,
        payment_id: None,
        amount: c.amount,
        reason: REFUND_REASON,
        mode: "cash",
        reference_number: Some(c.reference),
        refunded_by: Some(c.refunded_by),
    }
}

#[cfg(test)]
mod tests {
    use super::{to_gateway, to_posting};
    use medbrains_pharmacy::storefront::refunds::{CashRefund, OnlineRefund, REFUND_REASON};
    use rust_decimal::Decimal;
    use uuid::Uuid;

    #[test]
    fn an_online_refund_asks_for_exactly_what_is_owed() {
        let (txn, by) = (Uuid::new_v4(), Uuid::new_v4());
        let r = to_gateway(OnlineRefund {
            txn_id: txn,
            amount: Decimal::new(12_550, 2),
            refunded_by: by,
        });
        assert_eq!(r.txn_id, txn);
        assert_eq!(
            r.amount,
            Some(Decimal::new(12_550, 2)),
            "never 'all that is left'"
        );
        assert_eq!(r.reason, REFUND_REASON);
        assert_eq!(r.refunded_by, Some(by));
    }

    #[test]
    fn a_cash_refund_posts_as_cash_against_the_bill() {
        let (tenant, invoice, by) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let p = to_posting(CashRefund {
            tenant_id: tenant,
            invoice_id: invoice,
            amount: Decimal::new(4_000, 2),
            reference: "STORE-RF-abc",
            refunded_by: by,
        });
        assert_eq!((p.tenant_id, p.invoice_id), (tenant, invoice));
        assert_eq!(p.payment_id, None);
        assert_eq!(p.amount, Decimal::new(4_000, 2));
        assert_eq!((p.reason, p.mode), (REFUND_REASON, "cash"));
        assert_eq!(p.reference_number, Some("STORE-RF-abc"));
        assert_eq!(p.refunded_by, Some(by));
    }
}
