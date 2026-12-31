//! Discharge take-home medicines: bagging them into a pharmacy order when
//! the `rx_dispensed` step is stamped, and refusing the step when that fails
//! (#5953). Split from `lib.rs` to keep it inside its size budget.
//!
//! The order itself is the pharmacy's to make: the server installs that call
//! with [`install_order_raiser`], so this crate does not build the pharmacy
//! brick (docs/decisions/2026-11-30-pharmacy-cluster-prescribing.md).

// The workspace denies `unreachable_pub`, which wants these `pub(crate)`;
// clippy's nursery `redundant_pub_crate` asks for the opposite.
#![allow(clippy::redundant_pub_crate)]

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use rust_decimal::Decimal;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use medbrains_core::permissions;
use medbrains_health_services::patient::{HandOff, PHARMACY, hand_off};
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};

/// One take-home line, as the pharmacy order receives it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DischargeLine {
    /// `None` for a typed line or one bought outside: nothing here sells it.
    pub catalog_item_id: Option<Uuid>,
    pub drug_name: String,
    pub quantity: i32,
    pub unit_price: Decimal,
    pub buy_outside: bool,
}

/// The take-home medicines of one discharge summary, to become one order.
#[derive(Debug)]
pub struct DischargeOrder {
    pub patient_id: Uuid,
    pub encounter_id: Option<Uuid>,
    pub summary_id: Uuid,
    pub items: Vec<DischargeLine>,
}

/// Makes the pharmacy order in the step's transaction; its id.
pub type RaiseOrder =
    for<'a, 't> fn(
        &'a mut Transaction<'t, Postgres>,
        &'a Claims,
        &'a DischargeOrder,
    ) -> Pin<Box<dyn Future<Output = Result<Uuid, AppError>> + Send + 'a>>;

/// The server's order maker; unset in a binary built without the pharmacy.
static RAISE_ORDER: OnceLock<RaiseOrder> = OnceLock::new();

/// The refusal when no pharmacy is installed to make the order.
const NO_PHARMACY: &str = "This server has no pharmacy module to make the take-home order.";

/// Installs the pharmacy's order maker once, when the router is built; a
/// second call keeps the first.
pub fn install_order_raiser(raise: RaiseOrder) {
    // ponytail: first install wins; there is one pharmacy.
    let _ = RAISE_ORDER.set(raise);
}

/// Bags the discharge medicines and hands the order to the pharmacy, the way
/// an order raised at its counter is, so its staff can open it. Routing runs
/// before the step commits: a routing failure after commit would leave the
/// step done and the order unreachable with nothing left to retry. Here it
/// refuses the step like any other failure, and a retry repeats both (the
/// hand-off is idempotent; an existing order is routed again, which also
/// heals one bagged before routing existed).
pub(crate) async fn bag_and_route(
    state: &AppState,
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    admission_id: Uuid,
) -> Result<(), AppError> {
    if let Some(order_id) = autobag_discharge_meds(tx, claims, admission_id).await? {
        // The pharmacy's department reaches the order, whoever raised it;
        // through health services, the kernel's patient spine (RFC-HOSPITAL-OS §3a).
        let to_pharmacy = HandOff {
            object_type: "pharmacy_order",
            object_id: order_id,
            department_code: PHARMACY,
        };
        hand_off(state, claims, to_pharmacy).await?;
    }
    Ok(())
}

/// Sorts an autobag error into its kind, for the log (never the message,
/// which can name a drug), and the reason staff can act on, or `None` for a
/// fault. `NotFound` (the visit on the summary is gone) is a refusal: as a
/// bare 404 on the step the nurse would read the admission as missing.
fn classify_bag_error(err: &AppError) -> (&'static str, Option<String>) {
    match err {
        AppError::BadRequest(m) => ("bad_request", Some(m.clone())),
        AppError::Conflict(m) => ("conflict", Some(m.clone())),
        AppError::ForbiddenReason(m) => ("forbidden", Some(m.clone())),
        AppError::NotFound => (
            "not_found",
            Some("A record the order needs, such as the visit, was not found.".to_owned()),
        ),
        AppError::Database(_) => ("database", None),
        _ => ("other", None),
    }
}

/// The answer when the take-home medicines could not become a pharmacy
/// order (#5953). The step is refused, not stamped: "meds dispensed" ticked
/// with no order behind it is how a patient went home without them. The
/// request's transaction is already dropped, so no half-made order stays.
/// The failure is logged by id and the pharmacy is told through its inbox;
/// the nurse gets the reason and whether pharmacy was reached.
pub(crate) async fn refuse_unbagged_step(
    state: &AppState,
    claims: &Claims,
    admission_id: Uuid,
    err: AppError,
) -> AppError {
    let (kind, refusal) = classify_bag_error(&err);
    tracing::error!(
        tenant_id = %claims.tenant_id,
        admission_id = %admission_id,
        user_id = %claims.sub,
        error_kind = kind,
        "discharge medicines could not become a pharmacy order; rx_dispensed refused"
    );
    let reason = refusal
        .clone()
        .unwrap_or_else(|| "The system could not create the order.".to_owned());
    let told = match tell_pharmacy_unbagged(state, claims, admission_id, &reason).await {
        Ok(told) => told,
        Err(notify_err) => {
            tracing::error!(
                tenant_id = %claims.tenant_id,
                admission_id = %admission_id,
                error_kind = classify_bag_error(&notify_err).0,
                "could not notify pharmacy of a discharge order that was not made"
            );
            0
        }
    };
    // Administrators always hold the permission, so `told` can count only
    // them: say who, not "pharmacy staff".
    let who = if told > 0 {
        format!(
            "Notified {told} of the staff who can raise pharmacy orders (administrators included)."
        )
    } else {
        "Nobody who can raise pharmacy orders could be notified: call the pharmacy.".to_owned()
    };
    let message = format!(
        "No pharmacy order was made for the take-home medicines, so this step is not marked. \
         {reason} {who}"
    );
    // A fault stays a fault (500), never dressed up as a refusal.
    if refusal.is_some() {
        AppError::Conflict(message)
    } else {
        err
    }
}

/// Puts the unbagged discharge in the inbox of everyone who can raise a
/// pharmacy order, in its own transaction since the request's rolled back.
/// Returns how many were told.
async fn tell_pharmacy_unbagged(
    state: &AppState,
    claims: &Claims,
    admission_id: Uuid,
    reason: &str,
) -> Result<usize, AppError> {
    let mut tx =
        medbrains_kernel::begin(&state.db, medbrains_kernel::Actor::from_claims(claims)).await?;
    let told = medbrains_notifications::notify_permission_holders(
        &mut tx,
        claims.tenant_id,
        permissions::pharmacy::dispensing::CREATE,
        claims.sub,
        |user_id| medbrains_notifications::NewNotification {
            user_id,
            kind: "warning",
            title: "Discharge medicines have no pharmacy order",
            body: Some(reason),
            category: Some("Pharmacy"),
            entity_type: Some("admission"),
            entity_id: Some(admission_id),
            action_url: Some("/pharmacy"),
        },
    )
    .await?;
    tx.commit().await?;
    Ok(told)
}

#[derive(serde::Deserialize)]
struct DischargeMedItem {
    drug_name: Option<String>,
    catalog_item_id: Option<Uuid>,
    quantity: Option<i32>,
    unit_price: Option<Decimal>,
    #[serde(default)]
    buy_outside: bool,
}

/// Builds the discharge pharmacy order from the summary's medicines list.
/// `Ok(Some(order))` when it made one or one already exists for the
/// summary, `Ok(None)` when there was nothing to make (no summary, nothing
/// sold here). With something to make and no pharmacy installed, a refusal
/// the nurse reads: the step is never stamped with no order behind it.
async fn autobag_discharge_meds(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    admission_id: Uuid,
) -> Result<Option<Uuid>, AppError> {
    let summary: Option<(Uuid, Option<Uuid>, serde_json::Value)> = sqlx::query_as(
        "SELECT ds.id, a.encounter_id, ds.medications_on_discharge \
         FROM ipd_discharge_summaries ds \
         JOIN admissions a ON a.id = ds.admission_id \
         WHERE ds.admission_id = $1 AND ds.tenant_id = $2 \
         ORDER BY ds.created_at DESC LIMIT 1",
    )
    .bind(admission_id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut **tx)
    .await?;

    let Some((summary_id, encounter_id, meds_json)) = summary else {
        return Ok(None); // no discharge summary — nothing to bag
    };

    // Idempotency: skip if a discharge order already exists for this summary.
    let existing: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM pharmacy_orders \
         WHERE discharge_summary_id = $1 AND tenant_id = $2 LIMIT 1",
    )
    .bind(summary_id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut **tx)
    .await?;
    if existing.is_some() {
        return Ok(existing); // routed again by the caller; the hand-off is idempotent
    }

    let items = order_items(meds_json)?;
    // Nothing to bag when nothing on the list is sold here.
    if !items.iter().any(|i| i.catalog_item_id.is_some()) {
        return Ok(None);
    }

    // Resolve patient_id from the admission since we didn't carry it
    // through the summary join.
    let patient_id: Option<Uuid> =
        sqlx::query_scalar("SELECT patient_id FROM admissions WHERE id = $1 AND tenant_id = $2")
            .bind(admission_id)
            .bind(claims.tenant_id)
            .fetch_optional(&mut **tx)
            .await?;

    let Some(patient_id) = patient_id else {
        return Ok(None);
    };

    let raise = RAISE_ORDER
        .get()
        .ok_or_else(|| AppError::Conflict(NO_PHARMACY.to_owned()))?;
    let order = DischargeOrder {
        patient_id,
        encounter_id,
        summary_id,
        items,
    };
    Ok(Some(raise(tx, claims, &order).await?))
}

/// Reads the summary's medicines list into order lines. A medicine bought
/// outside, or typed without a catalogue item, carries no price.
fn order_items(meds_json: serde_json::Value) -> Result<Vec<DischargeLine>, AppError> {
    // An unreadable list is a failure, not "nothing to bag": reading it as
    // empty sent patients home with no order and no word (#5953).
    let meds: Vec<DischargeMedItem> = if meds_json.is_null() {
        Vec::new()
    } else {
        serde_json::from_value(meds_json).map_err(|_| {
            AppError::BadRequest(
                "The medicines list on the discharge summary could not be read.".to_owned(),
            )
        })?
    };
    // A medicine bought outside goes on the bag's order as such: listed for
    // the counter, never dispensed, never priced. A typed line carries no
    // price either: nothing here sells it (owner, 2026-11-09).
    meds.into_iter()
        .map(|m| {
            let Some(drug_name) = m
                .drug_name
                .as_deref()
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(str::to_owned)
            else {
                return Err(AppError::BadRequest(
                    "A medicine line on the discharge summary has no drug name.".to_owned(),
                ));
            };
            let sold_here = m.catalog_item_id.is_some() && !m.buy_outside;
            Ok(DischargeLine {
                catalog_item_id: m.catalog_item_id.filter(|_| sold_here),
                drug_name,
                quantity: m.quantity.unwrap_or(1).max(1),
                unit_price: m.unit_price.filter(|_| sold_here).unwrap_or(Decimal::ZERO),
                buy_outside: m.buy_outside,
            })
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Verifies `order_items` refuses a medicine line with missing or blank `drug_name`.
    #[test]
    fn order_items_refuses_unnamed_or_blank_drug_name() {
        let missing = json!([{ "quantity": 5 }]);
        assert!(matches!(order_items(missing), Err(AppError::BadRequest(_))));

        let blank = json!([{ "drug_name": "   ", "quantity": 2 }]);
        assert!(matches!(order_items(blank), Err(AppError::BadRequest(_))));
    }

    /// Verifies `order_items` keeps named lines and strips price on `buy_outside` items.
    #[test]
    fn order_items_accepts_named_lines_and_zeroes_buy_outside_price() {
        let catalog_id = Uuid::new_v4();
        let meds = json!([
            { "drug_name": "Paracetamol 500mg", "catalog_item_id": catalog_id, "quantity": 10, "unit_price": "2.50" },
            { "drug_name": "Vitamin D3", "catalog_item_id": catalog_id, "quantity": 4, "unit_price": "15.00", "buy_outside": true }
        ]);
        let parsed = order_items(meds).expect("valid lines");
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].drug_name, "Paracetamol 500mg");
        assert_eq!(parsed[0].catalog_item_id, Some(catalog_id));
        assert_eq!(parsed[1].catalog_item_id, None);
        assert_eq!(parsed[1].unit_price, Decimal::ZERO);
    }
}
