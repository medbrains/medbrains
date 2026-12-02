//! The departments the order basket sends to, built from the department
//! bricks (docs/decisions/2026-11-30-order-basket-without-bricks.md).
//!
//! `medbrains-order-basket` does not depend on the department bricks; it names
//! what it needs in [`medbrains_order_basket::departments`] and this crate
//! fills it in, installed by `install_all()`. A build without one of them
//! leaves its slot empty and the basket refuses those orders.

#[cfg(feature = "diet")]
use medbrains_order_basket::BasketDietItem;
#[cfg(feature = "radiology")]
use medbrains_order_basket::BasketRadiologyItem;
use medbrains_order_basket::Departments;
#[cfg(any(feature = "lab", feature = "radiology", feature = "diet"))]
use medbrains_order_basket::departments::{OrderFor, Pending, Tx};
#[cfg(feature = "lab")]
use medbrains_order_basket::{BasketLabItem, departments::Lab};
#[cfg(feature = "lab")]
use medbrains_server_core::{middleware::auth::Claims, state::AppState};
#[cfg(any(feature = "lab", feature = "radiology", feature = "diet"))]
use uuid::Uuid;

/// Every department this server is built with, for the basket.
pub(super) fn all() -> Departments {
    Departments {
        #[cfg(feature = "lab")]
        lab: Some(Lab {
            place: place_lab,
            grant_access: grant_lab_access,
        }),
        #[cfg(not(feature = "lab"))]
        lab: None,
        #[cfg(feature = "radiology")]
        radiology: Some(place_radiology),
        #[cfg(not(feature = "radiology"))]
        radiology: None,
        #[cfg(feature = "diet")]
        diet: Some(place_diet),
        #[cfg(not(feature = "diet"))]
        diet: None,
    }
}

/// The lab order a basket item asks for; the indication stands in for notes.
#[cfg(feature = "lab")]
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
#[cfg(feature = "lab")]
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
#[cfg(feature = "lab")]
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

/// The radiology order a basket item asks for.
#[cfg(feature = "radiology")]
fn radiology_request(
    at: OrderFor<'_>,
    it: &BasketRadiologyItem,
) -> medbrains_radiology::CreateOrderRequest {
    medbrains_radiology::CreateOrderRequest {
        patient_id: at.patient_id,
        encounter_id: Some(at.encounter_id),
        modality_id: it.modality_id,
        body_part: it.body_part.clone(),
        body_part_code: it.body_part_code.clone(),
        body_part_laterality: it.body_part_laterality,
        clinical_indication: it.clinical_indication.clone(),
        priority: it.priority.clone(),
        scheduled_at: it.scheduled_at.clone(),
        notes: it.notes.clone(),
        contrast_required: it.contrast_required,
        pregnancy_checked: it.pregnancy_checked,
        patient_pregnant: it.patient_pregnant,
        allergy_flagged: it.allergy_flagged,
        exam_id: it.exam_id,
        is_dummy: None,
    }
}

/// Places a basket radiology order, unbilled.
#[cfg(feature = "radiology")]
fn place_radiology<'a>(
    tx: &'a mut Tx<'_>,
    at: OrderFor<'a>,
    it: &'a BasketRadiologyItem,
) -> Pending<'a, Uuid> {
    Box::pin(async move {
        let options = medbrains_radiology::CreateOrderOptions { auto_bill: false };
        let req = radiology_request(at, it);
        medbrains_radiology::create_order_in_tx_with_options(tx, at.claims, &req, options)
            .await
            .map(|order| order.id)
    })
}

/// The diet order a basket item asks for, against the visit as its admission.
#[cfg(feature = "diet")]
fn diet_request(at: OrderFor<'_>, it: &BasketDietItem) -> medbrains_diet::CreateDietOrderRequest {
    medbrains_diet::CreateDietOrderRequest {
        patient_id: at.patient_id,
        admission_id: Some(at.encounter_id),
        template_id: it.template_id,
        diet_type: it.diet_type.clone(),
        special_instructions: it.special_instructions.clone(),
        allergies_flagged: None,
        is_npo: it.is_npo,
        npo_reason: None,
        start_date: it.start_date.clone(),
        end_date: it.end_date.clone(),
        calories_target: None,
        protein_g: None,
        carbs_g: None,
        fat_g: None,
        preferences: None,
    }
}

/// Places a basket diet order.
#[cfg(feature = "diet")]
fn place_diet<'a>(
    tx: &'a mut Tx<'_>,
    at: OrderFor<'a>,
    it: &'a BasketDietItem,
) -> Pending<'a, Uuid> {
    Box::pin(async move {
        let req = diet_request(at, it);
        medbrains_diet::create_diet_order_in_tx(tx, at.claims, &req)
            .await
            .map(|order| order.id)
    })
}
