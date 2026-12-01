//! What the basket asks of the departments that take its orders.
//!
//! The basket does not build against the department bricks
//! (docs/decisions/2026-11-30-order-basket-without-bricks.md). Each is a slot
//! of [`Departments`] that `medbrains-wiring` fills and installs with [`install`];
//! an empty slot means the department is not in this build, and its orders are
//! refused.

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use uuid::Uuid;

use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};

use crate::{BasketDietItem, BasketItem, BasketLabItem, BasketRadiologyItem};

/// The basket's transaction.
pub type Tx<'t> = sqlx::Transaction<'t, sqlx::Postgres>;

/// A department's answer, borrowed for `'a`.
pub type Pending<'a, T> = Pin<Box<dyn Future<Output = Result<T, AppError>> + Send + 'a>>;

/// The visit an order is placed against, and who places it.
#[derive(Debug, Clone, Copy)]
pub struct OrderFor<'a> {
    pub claims: &'a Claims,
    pub encounter_id: Uuid,
    pub patient_id: Uuid,
}

/// Places one order of item type `I` inside the basket's transaction and
/// returns the new order's id. It must not bill: the basket bills nothing.
pub type Place<I> = for<'a, 't> fn(&'a mut Tx<'t>, OrderFor<'a>, &'a I) -> Pending<'a, Uuid>;

/// Runs once the basket has committed, for one order the department placed.
pub type AfterCommit = for<'a> fn(&'a AppState, &'a Claims, Uuid) -> Pending<'a, ()>;

/// The laboratory: places the order, then links who may act on it.
#[derive(Debug, Clone, Copy)]
pub struct Lab {
    pub place: Place<BasketLabItem>,
    pub grant_access: AfterCommit,
}

/// Every department the basket can send to. The server fills the slots of the
/// bricks it is built with.
#[derive(Debug, Clone, Copy, Default)]
pub struct Departments {
    pub lab: Option<Lab>,
    pub radiology: Option<Place<BasketRadiologyItem>>,
    pub diet: Option<Place<BasketDietItem>>,
}

/// The departments the server installed; unset in a binary built without them.
static INSTALLED: OnceLock<Departments> = OnceLock::new();

/// Installs the departments the basket sends to, once, when the router is
/// built; a second call keeps the first.
pub fn install(departments: Departments) {
    let _ = INSTALLED.set(departments);
}

/// The installed departments; with none installed every slot is empty and
/// those orders are refused.
pub(crate) fn installed() -> Departments {
    INSTALLED.get().copied().unwrap_or_default()
}

/// The refusal for an order whose department this build does not have.
fn unavailable(brick: &str) -> AppError {
    AppError::BadRequest(format!(
        "{} is not available at this hospital; remove this order",
        brick_name(brick)
    ))
}

/// A brick's display name, or its id when it has none.
fn brick_name(brick: &str) -> &str {
    medbrains_core::bricks::find(brick).map_or(brick, |b| b.name)
}

impl Departments {
    /// Places an order through the department that takes it, as
    /// `(order type, order id)`; `None` for an item the basket places itself.
    ///
    /// # Errors
    /// The department refused the order, or is not in this build.
    pub async fn place(
        &self,
        tx: &mut Tx<'_>,
        at: OrderFor<'_>,
        item: &BasketItem,
    ) -> Option<Result<(&'static str, Uuid), AppError>> {
        let placed = match item {
            BasketItem::Lab(it) => match self.lab {
                Some(lab) => (lab.place)(tx, at, it).await.map(|id| ("lab", id)),
                None => Err(unavailable("lab")),
            },
            BasketItem::Radiology(it) => match self.radiology {
                Some(place) => place(tx, at, it).await.map(|id| ("radiology", id)),
                None => Err(unavailable("radiology")),
            },
            BasketItem::Diet(it) => match self.diet {
                Some(place) => place(tx, at, it).await.map(|id| ("diet", id)),
                None => Err(unavailable("diet")),
            },
            _ => return None,
        };
        Some(placed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_department_missing_from_the_build_is_refused_by_its_name() {
        let message = unavailable("lab").to_string();
        assert!(
            message.contains("Laboratory (LIS) is not available"),
            "{message}"
        );
    }
}
