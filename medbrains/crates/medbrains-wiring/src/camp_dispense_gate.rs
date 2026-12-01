//! A camp's offline dispense of a Schedule H/H1 medicine is checked at sync
//! by the pharmacy's schedule gate. Camp asks through a gate installed here,
//! where both are linked, so camp builds without the pharmacy
//! (docs/decisions/2026-11-30-pharmacy-cluster-camp.md).

use std::future::Future;
use std::pin::Pin;

use medbrains_camp::pharmacy_sync::{CampDispense, exception_note};
use medbrains_pharmacy::rx_safety::{self, CAMP_DISPENSE_EXCEPTION, Subject};
use medbrains_pharmacy::schedule_gate::{GateInput, enforce_schedule_compliance};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use sqlx::{Postgres, Transaction};

/// The schedule gate on a posted camp dispense. A pass is `None`; a refusal
/// (`BadRequest`) is filed on the order as a `CAMP_DISPENSE_EXCEPTION` and
/// its note returned, and the dispense stands; any other error is a fault.
pub(super) fn gate<'a, 't>(
    tx: &'a mut Transaction<'t, Postgres>,
    claims: &'a Claims,
    dispense: CampDispense,
) -> Pin<Box<dyn Future<Output = Result<Option<String>, AppError>> + Send + 'a>> {
    Box::pin(async move {
        let gate = enforce_schedule_compliance(
            tx,
            claims.tenant_id,
            dispense.order_id,
            &GateInput::default(),
        )
        .await;
        match gate {
            Ok(_) => Ok(None),
            Err(AppError::BadRequest(reason)) => {
                let note = exception_note(&reason);
                rx_safety::file_dispense_refusal_in_tx(
                    tx,
                    claims,
                    &subject(dispense),
                    CAMP_DISPENSE_EXCEPTION,
                    &AppError::BadRequest(note.clone()),
                )
                .await?;
                Ok(Some(note))
            }
            Err(fault) => Err(fault),
        }
    })
}

/// The pharmacy's subject for a camp dispense: the patient, the visit, and
/// the order the exception is filed against.
const fn subject(d: CampDispense) -> Subject {
    Subject {
        patient_id: d.patient_id,
        encounter_id: d.encounter_id,
        record_id: Some(d.order_id),
    }
}

#[cfg(test)]
mod tests {
    use super::subject;
    use medbrains_camp::pharmacy_sync::CampDispense;
    use uuid::Uuid;

    #[test]
    fn the_exception_is_filed_against_the_posted_order() {
        let (patient, visit, order) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let s = subject(CampDispense {
            patient_id: patient,
            encounter_id: Some(visit),
            order_id: order,
        });
        assert_eq!(
            (s.patient_id, s.encounter_id, s.record_id),
            (patient, Some(visit), Some(order))
        );
    }
}
