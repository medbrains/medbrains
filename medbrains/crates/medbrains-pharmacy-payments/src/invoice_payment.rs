//! Locked invoice-payment validation for pharmacy POS.

use crate::CreatePaymentRequest as Req;
use medbrains_core::billing::InvoiceStatus as S;
use medbrains_health_services::patient::{links, require_access_via};
use medbrains_server_core::error::AppError::{self, BadRequest as Bad, Conflict as Cf};
use medbrains_server_core::{middleware::auth::Claims, state::AppState};
use rust_decimal::Decimal as D;

type Tx<'a> = sqlx::Transaction<'a, sqlx::Postgres>;
type R = Result<(), AppError>;

/// Validate positive POS amount and invoice access before starting a DB transaction.
pub(crate) async fn check_access(s: &AppState, c: &Claims, b: &Req) -> R {
    if b.amount <= D::ZERO {
        return Err(Bad("Amount must be positive".into()));
    }
    if let Some(inv) = b.invoice_id {
        require_access_via(s, c, links::INVOICE, inv).await?;
    }
    Ok(())
}

/// Validate a POS payment against an invoice's locked status and balances.
pub(crate) fn check_invoice_payment(st: S, total: D, paid: D, amt: D) -> R {
    let due = total - paid;
    if matches!(st, S::Paid | S::Cancelled | S::Refunded) || due <= D::ZERO {
        return Err(Cf("Bill is settled, cancelled, or refunded".into()));
    }
    if amt <= D::ZERO || amt > due {
        return Err(Bad(format!("Payment {amt} exceeds {due}")));
    }
    Ok(())
}

/// Lock the invoice `FOR UPDATE` (audit chain first) and validate payment bounds/status.
pub(crate) async fn lock_invoice(tx: &mut Tx<'_>, c: &Claims, b: &Req) -> R {
    if let Some(inv) = b.invoice_id {
        medbrains_db::pool::take_audit_chain_first(tx, &c.tenant_id).await?;
        let s = "SELECT status, total_amount, paid_amount FROM invoices WHERE id = $1 AND tenant_id = $2 FOR UPDATE";
        let q = sqlx::query_as(s).bind(inv).bind(c.tenant_id);
        let (st, tot, paid): (S, D, D) = q
            .fetch_optional(&mut **tx)
            .await?
            .ok_or(AppError::NotFound)?;
        check_invoice_payment(st, tot, paid, b.amount)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::check_invoice_payment as chk;
    use medbrains_core::billing::InvoiceStatus as S;
    use rust_decimal::Decimal as D;

    /// BIL-3: POS payments reject non-positive amounts, terminal bills, and overpayments.
    #[test]
    fn pos_payment_blocks_negative_terminal_and_overpayment() {
        let h = D::from(100);
        for (p, a) in [(0, 0), (0, -5), (60, 41)] {
            assert!(chk(S::Issued, h, D::from(p), D::from(a)).is_err());
        }
        for s in [S::Paid, S::Cancelled, S::Refunded] {
            assert!(chk(s, h, D::ZERO, D::ONE).is_err());
        }
        assert!(chk(S::Issued, h, D::from(60), D::from(40)).is_ok());
    }
}
