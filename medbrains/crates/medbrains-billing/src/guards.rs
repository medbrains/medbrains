//! Row-locking and state-machine guards for billing money mutations.

use crate::{AddInvoiceItemRequest as ItemReq, adjustments::AddDiscountRequest as DiscReq};
use medbrains_core::billing::{BadDebtWriteOff, BillingConcession, CreditNote, InvoiceStatus as S};
use medbrains_server_core::error::AppError::{self, BadRequest as Bad, Conflict as Cf};
use medbrains_server_services::billing::recalculate_invoice_totals;
use rust_decimal::Decimal as D;
use uuid::Uuid;

type Tx<'a> = sqlx::Transaction<'a, sqlx::Postgres>;
type R<T = ()> = Result<T, AppError>;

/// Validate discount type and value bounds before mutating a draft invoice.
pub(crate) fn validate_discount(kind: &str, val: D) -> R {
    let k = kind.trim();
    let cap = if k == "percentage" {
        D::from(100)
    } else {
        D::MAX
    };
    if !matches!(k, "percentage" | "fixed" | "concession") || val <= D::ZERO || val > cap {
        return Err(Bad("Invalid discount type or value".into()));
    }
    Ok(())
}

/// Validate positive quantity, non-negative price, and tax bounds.
pub(crate) fn validate_item(qty: i32, price: D, tax: D) -> R {
    if qty <= 0 || price < D::ZERO || tax < D::ZERO || tax > D::from(100) {
        return Err(Bad("Invalid item quantity, price, or tax".into()));
    }
    Ok(())
}

/// Refuse a credit note exceeding remaining cash paid after write-offs and prior credit notes.
pub(crate) fn credit_note_guard(st: S, paid: D, wo: D, cred: D, req: D) -> R {
    let left = (paid - wo - cred).max(D::ZERO);
    if !matches!(st, S::Paid | S::PartiallyPaid) || left <= D::ZERO || req > left {
        return Err(Bad(format!("Credit note exceeds creditable cash: {left}")));
    }
    Ok(())
}

/// Validate locked invoice status and balance on write-off approval.
pub(crate) fn write_off_refusal(st: S, total: D, paid: D, amt: D) -> R {
    if !matches!(st, S::Issued | S::PartiallyPaid) {
        return Err(Cf("Only open invoices can be written off".into()));
    }
    if amt > total - paid {
        return Err(Bad(format!("Write-off {amt} exceeds balance")));
    }
    Ok(())
}

/// Validate locked invoice status and paid balance on concession approval.
pub(crate) fn concession_refusal(st: S, tot: D, paid: D, disc: D) -> R {
    if matches!(st, S::Paid | S::Cancelled | S::Refunded) || tot - disc < paid {
        return Err(Cf("Invoice state forbids concession".into()));
    }
    Ok(())
}

/// Sum active and used credit notes already minted against `inv`.
pub(crate) async fn credited_sum(tx: &mut Tx<'_>, tid: Uuid, inv: Uuid) -> R<D> {
    let s = "SELECT COALESCE(SUM(amount), 0)::numeric FROM credit_notes WHERE invoice_id = $1 AND tenant_id = $2 AND status IN ('active', 'used') AND deleted_at IS NULL";
    let q = sqlx::query_scalar(s).bind(inv).bind(tid);
    Ok(q.fetch_one(&mut **tx).await?)
}

/// Lock an invoice `FOR UPDATE` (audit chain first) and return `(status, total, paid)`.
async fn lock_inv(tx: &mut Tx<'_>, tid: Uuid, inv: Uuid) -> R<(S, D, D)> {
    medbrains_db::pool::take_audit_chain_first(tx, &tid).await?;
    let s = "SELECT status, total_amount, paid_amount FROM invoices WHERE id = $1 AND tenant_id = $2 FOR UPDATE";
    let q = sqlx::query_as(s).bind(inv).bind(tid);
    q.fetch_optional(&mut **tx).await?.ok_or(AppError::NotFound)
}

/// Lock an invoice `FOR UPDATE` and require `Draft` status.
pub(crate) async fn lock_draft(tx: &mut Tx<'_>, tid: Uuid, inv: Uuid) -> R {
    if lock_inv(tx, tid, inv).await?.0 != S::Draft {
        return Err(Cf("Only draft invoices can be modified".into()));
    }
    Ok(())
}

/// Validate item bounds and lock the `Draft` invoice before inserting an item.
pub(crate) async fn add_item_guard(tx: &mut Tx<'_>, tid: Uuid, inv: Uuid, b: &ItemReq) -> R {
    validate_item(b.quantity, b.unit_price, b.tax_percent.unwrap_or(D::ZERO))?;
    lock_draft(tx, tid, inv).await
}

/// Validate discount input, lock the `Draft` invoice, and cap active discounts at 10.
pub(crate) async fn add_discount_guard(tx: &mut Tx<'_>, tid: Uuid, inv: Uuid, b: &DiscReq) -> R {
    validate_discount(&b.discount_type, b.discount_value)?;
    lock_draft(tx, tid, inv).await?;
    let s = "SELECT COUNT(*) FROM invoice_discounts WHERE invoice_id = $1 AND tenant_id = $2 AND deleted_at IS NULL";
    let q = sqlx::query_scalar::<_, i64>(s).bind(inv).bind(tid);
    if q.fetch_one(&mut **tx).await? >= 10 {
        return Err(Cf("Maximum of 10 active discounts reached".into()));
    }
    Ok(())
}

/// Refuse applying a credit note created by the same user (maker-checker).
pub(crate) fn forbid_self_apply(note: &CreditNote, actor: Uuid) -> R {
    if note.created_by == Some(actor) {
        return Err(Cf("Creator cannot apply own credit note".into()));
    }
    Ok(())
}

/// Lock invoice `FOR UPDATE` and re-check status and balance on write-off approval.
pub(crate) async fn lock_write_off(tx: &mut Tx<'_>, tid: Uuid, wo: &BadDebtWriteOff) -> R {
    let (st, total, paid) = lock_inv(tx, tid, wo.invoice_id).await?;
    write_off_refusal(st, total, paid, wo.amount)
}

/// Lock invoice `FOR UPDATE`, verify state & item total atomically, and apply the concession.
pub(crate) async fn apply_concession(tx: &mut Tx<'_>, tid: Uuid, r: &BillingConcession) -> R {
    if let (Some(inv), Some(item)) = (r.invoice_id, r.invoice_item_id) {
        let (st, tot, paid) = lock_inv(tx, tid, inv).await?;
        concession_refusal(st, tot, paid, r.concession_amount)?;
        let u = "UPDATE invoice_items SET total_price = $4 WHERE id = $1 AND invoice_id = $2 AND tenant_id = $3 AND total_price = $5 RETURNING id";
        let q = sqlx::query_scalar::<_, Uuid>(u)
            .bind(item)
            .bind(inv)
            .bind(tid);
        let hit = q
            .bind(r.final_amount)
            .bind(r.original_amount)
            .fetch_optional(&mut **tx)
            .await?;
        hit.ok_or_else(|| Cf("Invoice item missing or changed".into()))?;
        recalculate_invoice_totals(tx, inv, tid).await?;
    }
    Ok(())
}
