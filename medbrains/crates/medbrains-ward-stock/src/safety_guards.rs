//! Safety guards for ward PAR replenishment (`M7-5`).

use medbrains_server_core::error::AppError;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// Serializes concurrent replenishments for the same ward within a transaction (`M7-5`).
pub(crate) async fn lock_ward_replenish_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    department_id: Uuid,
) -> Result<(), AppError> {
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtextextended('ward_replenish:' || $1::uuid::text || ':' || $2::uuid::text, 0))",
        tenant_id,
        department_id,
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Computes the non-negative issue quantity bounded by PAR gap and available stock (`M7-5`).
pub(crate) fn replenish_issue_qty(gap: i32, available: i32) -> i32 {
    gap.min(available).max(0)
}

/// Fails with `409 Conflict` when a guarded stock decrement returned no row (`M7-5`).
pub(crate) fn ensure_stock_decremented(remaining: Option<i32>) -> Result<i32, AppError> {
    remaining.ok_or_else(|| AppError::Conflict("Insufficient pharmacy stock".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ward_replenish_guards_clamp_and_require_decrement() {
        assert_eq!(replenish_issue_qty(50, 30), 30);
        assert_eq!(replenish_issue_qty(20, 50), 20);
        assert_eq!(replenish_issue_qty(20, -5), 0);
        assert_eq!(ensure_stock_decremented(Some(0)).ok(), Some(0));
        assert!(ensure_stock_decremented(None).is_err());
    }
}
