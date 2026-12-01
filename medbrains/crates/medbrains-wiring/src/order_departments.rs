//! The departments the order basket sends to, built from the department
//! bricks (docs/decisions/2026-11-30-order-basket-without-bricks.md).
//!
//! `medbrains-order-basket` does not depend on the department bricks; it names
//! what it needs in [`medbrains_order_basket::departments`] and this crate
//! fills it in, installed by `install_all()`. A build without one of them
//! leaves its slot empty and the basket refuses those orders.

use medbrains_order_basket::departments::{Lab, OrderFor, Pending, Tx};
use medbrains_order_basket::{BasketLabItem, Departments};
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;
use uuid::Uuid;

/// Every department this server has, for the basket.
pub(super) fn all() -> Departments {
    Departments {
        lab: Some(Lab {
            place: place_lab,
            grant_access: grant_lab_access,
        }),
    }
}

/// The lab order a basket item asks for; the indication stands in for notes.
fn lab_request(at: OrderFor<'_>, it: &BasketLabItem) -> medbrains_lab::CreateOrderRequest {
    medbrains_lab::CreateOrderRequest {
        encounter_id: at.encounter_id,
        patient_id: at.patient_id,
        test_id: it.test_id,
        priority: it.priority.clone(),
        notes: it.notes.clone().or_else(|| it.indication.clone()),
        is_dummy: None,
    }
}

/// Places a basket lab order, unbilled (the basket bills nothing).
fn place_lab<'a>(tx: &'a mut Tx<'_>, at: OrderFor<'a>, it: &'a BasketLabItem) -> Pending<'a, Uuid> {
    Box::pin(async move {
        let options = medbrains_lab::CreateOrderOptions { auto_bill: false };
        let req = lab_request(at, it);
        medbrains_lab::create_order_in_tx_with_options(tx, at.claims, &req, options)
            .await
            .map(|order| order.id)
    })
}

/// Links who may act on a lab order the basket placed, once it has committed.
fn grant_lab_access<'a>(
    state: &'a AppState,
    claims: &'a Claims,
    order_id: Uuid,
) -> Pending<'a, ()> {
    Box::pin(medbrains_lab::grant_lab_order_access(
        state,
        claims,
        order_id,
        "order_basket_lab_order_created",
    ))
}
