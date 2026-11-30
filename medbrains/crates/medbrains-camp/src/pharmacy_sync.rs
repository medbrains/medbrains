//! Which medicines a camp may dispense offline and sync later.
//!
//! A camp's dispense arrives after the fact, from a device that had no
//! witness check, no NDPS register and no retained duplicate. Schedule X,
//! NDPS and controlled drugs therefore never travel this path: the sync
//! refuses the line and names it, and the drug is dispensed at a hospital
//! pharmacy counter. Schedule H and H1 lines go through the hospital's own
//! gate against the synced prescription. That gate is the pharmacy's: the
//! server installs it with [`install_dispense_gate`], so this crate does not
//! build the pharmacy brick
//! (docs/decisions/2026-11-30-pharmacy-cluster-camp.md).
//! A line with no catalogue item is refused, as everywhere medicine is sold:
//! it is picked from the catalogue, or added to it first by a pharmacist.
//!
//! A camp H/H1 dispense that fails the gate at sync had already happened: it
//! is posted (the stock left the shelf) and filed as a refused
//! `CAMP_DISPENSE_EXCEPTION` on the order, which the pharmacy's Orders tab
//! lists under "Camp exceptions" for review, instead of failing the event
//! and leaving the device to retry it for ever.
//!
//! A synced prescription is never signed at sync: a signature is the
//! doctor's word that they reviewed the record, given on the review screen
//! under a fresh step-up. It stays unsigned for the doctor's sign-off inbox,
//! and a camp H/H1 dispense on it meanwhile is posted as an exception. Signing
//! it later does not clear that exception; the pharmacist closes it on review.
//! A synced prescription names its doctor (`doctor_id`), or is refused: the
//! syncing device's user is not assumed to be the prescriber.

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use medbrains_core::pharmacy::PICK_FROM_CATALOGUE;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// A camp dispense already posted as a pharmacy order.
#[derive(Debug, Clone, Copy)]
pub struct CampDispense {
    pub patient_id: Uuid,
    pub encounter_id: Option<Uuid>,
    pub order_id: Uuid,
}

/// The pharmacy's H/H1 gate on a posted camp dispense, in the sync's
/// transaction: `None` passes; a refusal is filed on the order as a camp
/// dispense exception and its note returned.
pub type DispenseGate = for<'a, 't> fn(
    &'a mut Transaction<'t, Postgres>,
    &'a Claims,
    CampDispense,
) -> Pin<
    Box<dyn Future<Output = Result<Option<String>, AppError>> + Send + 'a>,
>;

/// The server's gate; unset in a binary built without the pharmacy brick.
static DISPENSE_GATE: OnceLock<DispenseGate> = OnceLock::new();

/// Installs the pharmacy's schedule gate once, when the router is built; a
/// second call keeps the first.
pub fn install_dispense_gate(gate: DispenseGate) {
    // ponytail: first install wins; there is one pharmacy.
    let _ = DISPENSE_GATE.set(gate);
}

/// The note filed, and returned to the device, when a camp dispense fails
/// the gate at sync.
pub fn exception_note(reason: &str) -> String {
    format!("Dispensed at the camp; flagged for pharmacist review. {reason}")
}

/// Hands a synced dispense to the pharmacy department, so its staff reach
/// it and a flagged one shows on their Camp exceptions list. Idempotent.
///
/// # Errors
/// The authorisation store could not record the hand-off.
pub(crate) async fn hand_order_to_pharmacy(
    state: &AppState,
    claims: &Claims,
    order_id: Uuid,
) -> Result<(), AppError> {
    // Through health services, the kernel's patient spine (RFC-HOSPITAL-OS §3a).
    use medbrains_health_services::patient::{HandOff, PHARMACY, hand_off};
    let to_pharmacy = HandOff {
        object_type: "pharmacy_order",
        object_id: order_id,
        department_code: PHARMACY,
    };
    hand_off(state, claims, to_pharmacy).await
}

/// The sync error for a line with no catalogue item.
pub(crate) fn free_text_line_refusal(drug_name: &str) -> String {
    format!("{drug_name}: {PICK_FROM_CATALOGUE}")
}

/// The sync error for a prescription that names no doctor.
pub(crate) const NO_PRESCRIBER: &str =
    "prescription sync requires doctor_id: a prescription names the doctor who wrote it";

/// The note on every synced prescription.
pub(crate) const UNSIGNED_NOTE: &str =
    "Prescription saved unsigned; its doctor signs it from the sign-off inbox";

/// Runs the schedule gate on a camp dispense that already happened. A pass
/// is `None`; a refusal is filed on the order as a `CAMP_DISPENSE_EXCEPTION`
/// and returned as the event's note, and the dispense stands.
///
/// Only an H/H1 refusal may be posted that way: the sync refuses Schedule X,
/// NDPS, controlled and free-text lines before the order exists, and this
/// checks that none reached it rather than post one as an exception.
///
/// With no gate installed the event is refused (503) and the device retries:
/// an H/H1 dispense is never posted unchecked.
///
/// # Errors
/// `Internal` when such a line reached the gate; `ServiceUnavailable` with no
/// gate; a database fault, or a gate error that is not a refusal.
pub(crate) async fn gate_camp_dispense(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    dispense: CampDispense,
) -> Result<Option<String>, AppError> {
    let order_id = dispense.order_id;
    let strict: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pharmacy_order_items oi \
                          LEFT JOIN pharmacy_catalog c \
                            ON c.id = oi.catalog_item_id AND c.tenant_id = oi.tenant_id \
                         WHERE oi.order_id = $1 AND oi.tenant_id = $2 AND oi.removed_at IS NULL \
                           AND (c.id IS NULL OR c.is_controlled \
                                OR c.drug_schedule::text IN ('X', 'NDPS') \
                                OR COALESCE(btrim(c.narcotic_class), '') <> ''))",
    )
    .bind(order_id)
    .bind(claims.tenant_id)
    .fetch_one(&mut **tx)
    .await?;
    if strict {
        return Err(AppError::Internal(
            "a Schedule X, NDPS, controlled or free-text line reached the camp H/H1 gate"
                .to_owned(),
        ));
    }
    let gate = DISPENSE_GATE.get().ok_or_else(|| {
        AppError::ServiceUnavailable(
            "This server has no pharmacy module to check the camp dispense against".to_owned(),
        )
    })?;
    gate(tx, claims, dispense).await
}

/// The sync error for one line, when its drug may not be dispensed by a camp.
pub(crate) fn controlled_line_refusal(
    drug_name: &str,
    schedule: Option<&str>,
    is_controlled: bool,
    narcotic_class: Option<&str>,
) -> Option<String> {
    let kind = match schedule {
        Some("X") => "Schedule X",
        Some("NDPS") => "NDPS",
        _ if is_controlled || narcotic_class.is_some_and(|c| !c.trim().is_empty()) => "controlled",
        _ => return None,
    };
    Some(format!(
        "{drug_name}: a {kind} drug cannot be dispensed through camp offline sync; dispense it at \
         the hospital pharmacy counter with a witness"
    ))
}

#[cfg(test)]
mod tests {
    use medbrains_core::pharmacy::PICK_FROM_CATALOGUE;

    use super::{controlled_line_refusal, exception_note, free_text_line_refusal};

    #[test]
    fn the_exception_note_says_it_was_dispensed_and_why_it_was_flagged() {
        let note = exception_note("Prescription not signed.");
        assert_eq!(
            note,
            "Dispensed at the camp; flagged for pharmacist review. Prescription not signed."
        );
    }

    #[test]
    fn a_free_text_line_is_named_and_sent_to_the_catalogue() {
        let m = free_text_line_refusal("Amoxicillin 500");
        assert_eq!(m, format!("Amoxicillin 500: {PICK_FROM_CATALOGUE}"));
    }

    #[test]
    fn only_schedule_x_ndps_and_controlled_lines_are_refused() {
        let x = controlled_line_refusal("Buprenorphine 2mg", Some("X"), true, None);
        assert!(x.is_some_and(|m| m.contains("Buprenorphine 2mg") && m.contains("Schedule X")));
        assert!(controlled_line_refusal("Morphine 10mg", Some("NDPS"), true, None).is_some());
        assert!(controlled_line_refusal("Tramadol", Some("H"), true, None).is_some());
        assert!(controlled_line_refusal("Codeine", None, false, Some("opioid")).is_some());
        assert!(controlled_line_refusal("Amoxicillin", Some("H"), false, None).is_none());
        assert!(controlled_line_refusal("Paracetamol", None, false, None).is_none());
    }
}
