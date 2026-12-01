//! What waits on gateway money landing on a bill (a pharmacy home delivery
//! paid in advance). The server installs it with [`install_on_invoice_paid`],
//! so this crate does not build the pharmacy brick
//! (docs/decisions/2026-11-30-pharmacy-cluster-payments.md).

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use medbrains_server_core::error::AppError;
use uuid::Uuid;

type Tx<'a> = sqlx::Transaction<'a, sqlx::Postgres>;

/// Runs in the posting's transaction once gateway money is on a bill:
/// (tenant, invoice).
pub type OnInvoicePaid =
    for<'a, 't> fn(
        &'a mut Tx<'t>,
        Uuid,
        Uuid,
    ) -> Pin<Box<dyn Future<Output = Result<(), AppError>> + Send + 'a>>;

/// The server's hook; unset in a binary built without the pharmacy brick.
static ON_INVOICE_PAID: OnceLock<OnInvoicePaid> = OnceLock::new();

/// Installs what runs when gateway money lands on a bill, once, when the
/// router is built; a second call keeps the first.
pub fn install_on_invoice_paid(hook: OnInvoicePaid) {
    // ponytail: one hook, first install wins; a list when a second brick waits on payment.
    let _ = ON_INVOICE_PAID.set(hook);
}

/// Runs the installed hook in the posting's transaction; with none installed
/// there is no delivery to release.
pub(super) async fn run(
    tx: &mut Tx<'_>,
    tenant_id: Uuid,
    invoice_id: Uuid,
) -> Result<(), AppError> {
    match ON_INVOICE_PAID.get() {
        Some(on_paid) => on_paid(tx, tenant_id, invoice_id).await,
        None => Ok(()),
    }
}
