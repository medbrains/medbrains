//! A home delivery the patient paid for in advance goes out once the gateway
//! money is on the bill. The payment brick asks through a hook installed
//! here, where both bricks are linked, so payments build without the
//! pharmacy (docs/decisions/2026-11-30-pharmacy-cluster-payments.md).

use std::future::Future;
use std::pin::Pin;

use medbrains_server_core::error::AppError;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// Releases the deliveries waiting on `invoice_id`, in the posting's
/// transaction, as the payment brick did before the hook.
pub(super) fn release_paid_deliveries<'a, 't>(
    tx: &'a mut Transaction<'t, Postgres>,
    tenant_id: Uuid,
    invoice_id: Uuid,
) -> Pin<Box<dyn Future<Output = Result<(), AppError>> + Send + 'a>> {
    Box::pin(medbrains_pharmacy_delivery::pay::release_paid(
        tx, tenant_id, invoice_id,
    ))
}
