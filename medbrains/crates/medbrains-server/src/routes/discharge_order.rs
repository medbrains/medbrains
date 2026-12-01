//! The discharge take-home medicines become a pharmacy order. IPD asks
//! through an order maker installed here, where both bricks are linked, so
//! post-discharge builds without the pharmacy
//! (docs/decisions/2026-11-30-pharmacy-cluster-prescribing.md).

use std::future::Future;
use std::pin::Pin;

use medbrains_ipd_post_discharge::discharge_meds::DischargeOrder;
use medbrains_pharmacy::{CreateOrderRequest, OrderItemInput, create_order_in_tx};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// Makes the discharge order through the pharmacy's own order path, with
/// every check a counter order gets; its id.
pub(super) fn raise<'a, 't>(
    tx: &'a mut Transaction<'t, Postgres>,
    claims: &'a Claims,
    order: &'a DischargeOrder,
) -> Pin<Box<dyn Future<Output = Result<Uuid, AppError>> + Send + 'a>> {
    Box::pin(async move {
        let made = create_order_in_tx(tx, claims, &to_request(order)).await?;
        Ok(made.order.id)
    })
}

/// The pharmacy's order request for a discharge: a `discharge` dispense tied
/// to its summary, no prescription, no package, no overrides.
fn to_request(order: &DischargeOrder) -> CreateOrderRequest {
    CreateOrderRequest {
        prescription_id: None,
        patient_id: order.patient_id,
        encounter_id: order.encounter_id,
        notes: Some("Auto-generated from discharge summary".to_owned()),
        items: order
            .items
            .iter()
            .map(|l| OrderItemInput {
                catalog_item_id: l.catalog_item_id,
                drug_name: l.drug_name.clone(),
                quantity: l.quantity,
                unit_price: l.unit_price,
                buy_outside: l.buy_outside,
            })
            .collect(),
        dispensing_type: Some("discharge".to_owned()),
        discharge_summary_id: Some(order.summary_id),
        billing_package_id: None,
        store_location_id: None,
        safety_override_reason: None,
        allergy_override_reason: None,
        is_dummy: None,
    }
}

#[cfg(test)]
mod tests {
    use super::to_request;
    use medbrains_ipd_post_discharge::discharge_meds::{DischargeLine, DischargeOrder};
    use rust_decimal::Decimal;
    use uuid::Uuid;

    #[test]
    fn a_discharge_becomes_a_discharge_dispense_on_its_summary() {
        let (patient, encounter, summary, item) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let req = to_request(&DischargeOrder {
            patient_id: patient,
            encounter_id: Some(encounter),
            summary_id: summary,
            items: vec![DischargeLine {
                catalog_item_id: Some(item),
                drug_name: "Amlodipine 5mg".to_owned(),
                quantity: 30,
                unit_price: Decimal::new(250, 2),
                buy_outside: false,
            }],
        });
        assert_eq!(
            (req.patient_id, req.encounter_id),
            (patient, Some(encounter))
        );
        assert_eq!(req.discharge_summary_id, Some(summary));
        assert_eq!(req.dispensing_type.as_deref(), Some("discharge"));
        assert_eq!(
            req.notes.as_deref(),
            Some("Auto-generated from discharge summary")
        );
        assert!(req.prescription_id.is_none() && req.billing_package_id.is_none());
        assert!(req.safety_override_reason.is_none() && req.allergy_override_reason.is_none());
        assert!(req.store_location_id.is_none() && req.is_dummy.is_none());
        let line = &req.items[0];
        assert_eq!(
            (line.catalog_item_id, line.drug_name.as_str(), line.quantity),
            (Some(item), "Amlodipine 5mg", 30)
        );
        assert_eq!(
            (line.unit_price, line.buy_outside),
            (Decimal::new(250, 2), false)
        );
    }
}
