//! A discharge summary as the prescription behind a Schedule H/H1 dispense.
//!
//! Discharge medicines carry no prescription row: the discharging doctor lists
//! them on the summary. The summary counts, line by line, only when all of
//! these hold — otherwise any holder of `dispensing.create` could attach an
//! old signed summary to an order for any H/H1 drug:
//!
//! - the order is a discharge dispense;
//! - the summary is this patient's (checked again when the order is created);
//! - it was finalized, or carries a signature, by someone with a doctor
//!   profile (finalizing needs only a permission a custom role may hold, so
//!   `finalized_by` is checked like the signer; a summary finalized before
//!   that column existed names nobody and counts for nothing);
//! - it is recent: the patient was discharged, or the summary finalized or
//!   signed, within `DISCHARGE_RX_DAYS`;
//! - the drug itself is listed in `medications_on_discharge`, matched on the
//!   catalogue item the stock leaves from, never on the line's free-text name,
//!   and every order on the summary together stays within the quantity listed
//!   (`schedule_gate`).

use axum::{
    Json,
    extract::{Extension, Query, State},
};
use chrono::{DateTime, Utc};
use medbrains_core::permissions;
use medbrains_kernel::{Actor, Claims, require_permission};
use medbrains_server_core::{error::AppError, state::AppState};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// How long a discharge summary backs Schedule H/H1 medicines.
pub const DISCHARGE_RX_DAYS: i32 = 7;

/// One medicine as `medications_on_discharge` lists it.
#[derive(Debug, Default, Deserialize)]
pub struct ListedMedicine {
    pub catalog_item_id: Option<Uuid>,
    pub drug_name: Option<String>,
    /// What the doctor listed: the cap across every order on the summary.
    pub quantity: Option<i32>,
}

/// Refuses a discharge summary that is not this patient's, when an order is
/// raised against it.
///
/// # Errors
/// `BadRequest` when the summary is missing, deleted, or another patient's.
pub async fn check_summary_patient(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    summary_id: Uuid,
    patient_id: Uuid,
) -> Result<(), AppError> {
    let theirs: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM ipd_discharge_summaries ds \
                          JOIN admissions a ON a.id = ds.admission_id AND a.tenant_id = ds.tenant_id \
                         WHERE ds.id = $1 AND ds.tenant_id = $2 AND ds.deleted_at IS NULL \
                           AND a.patient_id = $3)",
    )
    .bind(summary_id)
    .bind(tenant_id)
    .bind(patient_id)
    .fetch_one(&mut **tx)
    .await?;
    if theirs {
        Ok(())
    } else {
        Err(AppError::BadRequest(
            "That discharge summary does not belong to this patient.".to_owned(),
        ))
    }
}

/// The medicines a discharge summary prescribes for this order, or `None`
/// when the summary is not evidence for it (see the module comment).
///
/// # Errors
/// The database could not be read.
pub async fn discharge_medicines(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    order_id: Uuid,
) -> Result<Option<Vec<ListedMedicine>>, AppError> {
    let listed: Option<serde_json::Value> = sqlx::query_scalar(
        "SELECT ds.medications_on_discharge \
           FROM pharmacy_orders o \
           JOIN ipd_discharge_summaries ds ON ds.id = o.discharge_summary_id \
                AND ds.tenant_id = o.tenant_id AND ds.deleted_at IS NULL \
           JOIN admissions a ON a.id = ds.admission_id AND a.tenant_id = ds.tenant_id \
                AND a.patient_id = o.patient_id \
           LEFT JOIN signed_records sr ON sr.id = ds.signed_record_id \
                AND sr.tenant_id = ds.tenant_id AND sr.deleted_at IS NULL \
          WHERE o.id = $1 AND o.tenant_id = $2 \
            AND o.dispensing_type::text = 'discharge' \
            AND ((ds.status::text = 'finalized' \
                  AND EXISTS (SELECT 1 FROM doctor_profiles dp \
                               WHERE dp.user_id = ds.finalized_by AND dp.tenant_id = ds.tenant_id)) \
                 OR (ds.is_signed AND EXISTS (SELECT 1 FROM doctor_profiles dp \
                                               WHERE dp.user_id = sr.signer_user_id \
                                                 AND dp.tenant_id = ds.tenant_id))) \
            AND GREATEST(a.discharged_at, ds.finalized_at, sr.signed_at) \
                > now() - make_interval(days => $3)",
    )
    .bind(order_id)
    .bind(tenant_id)
    .bind(DISCHARGE_RX_DAYS)
    .fetch_optional(&mut **tx)
    .await?;
    // A list that does not parse lists nothing: no line is covered by it.
    Ok(listed.map(|value| serde_json::from_value(value).unwrap_or_default()))
}

/// Query parameters for listing a patient's discharge summaries from pharmacy.
#[derive(Debug, Deserialize)]
pub struct PatientDischargeSummariesQuery {
    pub patient_id: Uuid,
}

/// A patient discharge summary option shown on the pharmacy discharge-dispensing screen.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct PatientDischargeSummaryOption {
    pub id: Uuid,
    pub admission_id: Uuid,
    pub encounter_id: Option<Uuid>,
    pub status: String,
    pub created_at: DateTime<Utc>,
    pub finalized_at: Option<DateTime<Utc>>,
    pub medications_on_discharge: serde_json::Value,
    pub existing_order_id: Option<Uuid>,
}

/// Validates that a discharge-dispensing request has at least one item and no blank drug names.
///
/// # Errors
/// `BadRequest` when `items` is empty or any item has a blank `drug_name`.
pub fn validate_discharge_items(items: &[crate::OrderItemInput]) -> Result<(), AppError> {
    if items.is_empty() {
        return Err(AppError::BadRequest(
            "At least one item is required".to_owned(),
        ));
    }
    if items.iter().any(|item| item.drug_name.trim().is_empty()) {
        return Err(AppError::BadRequest(
            "Every medicine line must have a drug name.".to_owned(),
        ));
    }
    Ok(())
}

/// Lists recent discharge summaries for a patient so pharmacy can raise a linked take-home order.
///
/// # Errors
/// `Forbidden` when the caller lacks `pharmacy.dispensing.create` or patient access; `Database` on query error.
pub async fn list_patient_discharge_summaries(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Query(query): Query<PatientDischargeSummariesQuery>,
) -> Result<Json<Vec<PatientDischargeSummaryOption>>, AppError> {
    require_permission(&claims, permissions::pharmacy::dispensing::CREATE)?;
    medbrains_authz_gate::require_patient_pharmacy_access(&state, &claims, query.patient_id)
        .await?;

    let mut tx = medbrains_kernel::begin(&state.db, Actor::from_claims(&claims)).await?;

    let rows = sqlx::query_as::<_, PatientDischargeSummaryOption>(
        "SELECT ds.id, ds.admission_id, a.encounter_id, ds.status::text AS status, \
                ds.created_at, ds.finalized_at, \
                COALESCE(ds.medications_on_discharge, '[]'::jsonb) AS medications_on_discharge, \
                (SELECT po.id FROM pharmacy_orders po \
                  WHERE po.discharge_summary_id = ds.id AND po.tenant_id = ds.tenant_id \
                    AND po.deleted_at IS NULL \
                  ORDER BY po.created_at DESC LIMIT 1) AS existing_order_id \
           FROM ipd_discharge_summaries ds \
           JOIN admissions a ON a.id = ds.admission_id AND a.tenant_id = ds.tenant_id \
          WHERE ds.tenant_id = $1 AND ds.deleted_at IS NULL AND a.patient_id = $2 \
          ORDER BY ds.created_at DESC \
          LIMIT 20",
    )
    .bind(claims.tenant_id)
    .bind(query.patient_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal::Decimal;

    fn sample_item(name: &str) -> crate::OrderItemInput {
        crate::OrderItemInput {
            catalog_item_id: None,
            drug_name: name.to_owned(),
            quantity: 1,
            unit_price: Decimal::ZERO,
            buy_outside: false,
        }
    }

    /// Verifies `validate_discharge_items` rejects empty lists and blank drug names.
    #[test]
    fn validate_discharge_items_rejects_empty_and_blank() {
        assert!(matches!(
            validate_discharge_items(&[]),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_discharge_items(&[sample_item("   ")]),
            Err(AppError::BadRequest(_))
        ));
        assert!(validate_discharge_items(&[sample_item("Amoxicillin 500mg")]).is_ok());
    }
}
