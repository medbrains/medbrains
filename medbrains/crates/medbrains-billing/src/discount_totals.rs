//! Invoice discount aggregation and total recalculation helpers.

use medbrains_server_core::error::AppError;
#[cfg(test)]
use rust_decimal::Decimal;
use uuid::Uuid;

/// Recomputes `discount_amount` and `total_amount` on an invoice from all active discounts.
///
/// Percentage discounts scale against `subtotal`; fixed discounts add directly.
/// Soft-deleted rows (`deleted_at IS NOT NULL`) are excluded and totals never drop below zero.
pub(crate) async fn recalculate_invoice_discounts_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    invoice_id: Uuid,
    tenant_id: Uuid,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE invoices i SET \
         discount_amount = LEAST(i.subtotal + i.tax_amount, d.raw_discount), \
         total_amount = GREATEST(0, i.subtotal + i.tax_amount - LEAST(i.subtotal + i.tax_amount, d.raw_discount)), \
         updated_at = now() \
         FROM (SELECT COALESCE(ROUND(SUM(CASE WHEN idisc.discount_type = 'percentage' \
           THEN inv.subtotal * idisc.discount_value / 100 ELSE idisc.discount_value END), 2), 0) AS raw_discount \
           FROM invoices inv LEFT JOIN invoice_discounts idisc \
             ON idisc.invoice_id = inv.id AND idisc.tenant_id = inv.tenant_id AND idisc.deleted_at IS NULL \
           WHERE inv.id = $1 AND inv.tenant_id = $2) d \
         WHERE i.id = $1 AND i.tenant_id = $2",
    )
    .bind(invoice_id)
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Computes `(discount_amount, total_amount)` using the same rules as the SQL update.
///
/// Used by unit tests to verify flat, percentage, combined, and capped discount math.
#[cfg(test)]
fn compute_discount_and_total(
    subtotal: Decimal,
    tax_amount: Decimal,
    active_discounts: &[(&str, Decimal)],
) -> (Decimal, Decimal) {
    let hundred = Decimal::from(100);
    let raw: Decimal = active_discounts
        .iter()
        .map(|(kind, value)| {
            if *kind == "percentage" {
                subtotal * *value / hundred
            } else {
                *value
            }
        })
        .sum();
    let gross = subtotal + tax_amount;
    let clamped = raw.max(Decimal::ZERO).min(gross);
    let total = (gross - clamped).max(Decimal::ZERO);
    (clamped, total)
}

#[cfg(test)]
mod tests {
    use super::compute_discount_and_total;
    use rust_decimal::Decimal;
    use std::str::FromStr;

    /// Helper to parse a decimal literal in discount tests.
    fn dec(raw: &str) -> Decimal {
        Decimal::from_str(raw).unwrap_or(Decimal::ZERO)
    }

    /// Percentage discounts scale against subtotal rather than summing as flat units.
    #[test]
    fn percentage_discount_scales_against_subtotal_and_updates_total() {
        let (disc, total) =
            compute_discount_and_total(dec("1000"), dec("180"), &[("percentage", dec("10"))]);
        assert_eq!(disc, dec("100"));
        assert_eq!(total, dec("1080"));
    }

    /// Combined percentage and flat discounts clamp at gross invoice total.
    #[test]
    fn combined_discounts_cap_at_gross_total() {
        let (disc, total) = compute_discount_and_total(
            dec("500"),
            dec("90"),
            &[("percentage", dec("50")), ("fixed", dec("400"))],
        );
        assert_eq!(disc, dec("590"));
        assert_eq!(total, dec("0"));
    }

    /// Removing all active discounts restores zero discount and full gross total.
    #[test]
    fn empty_active_discounts_restores_gross_total() {
        let (disc, total) = compute_discount_and_total(dec("1200"), dec("60"), &[]);
        assert_eq!(disc, dec("0"));
        assert_eq!(total, dec("1260"));
    }
}
