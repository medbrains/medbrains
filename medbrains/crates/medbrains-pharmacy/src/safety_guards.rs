//! Safety guards for pharmacy Rx review, returns, quarantine, and stock movements.

use axum::Extension;
use medbrains_core::pharmacy_phase3::PharmacyRxStatus;
use medbrains_kernel::Claims;
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::client_ip::ClientIp;
use medbrains_server_core::state::AppState;
use medbrains_server_core::step_up::{StepUpProof, require_step_up};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::quarantine::DestroyRequest;
use crate::witnesses::{NdpsWitnessInput, verify_ndps_witness};

/// Rejects prescriptions already reviewed or linked to a pharmacy order (`M2-1`).
pub(crate) fn ensure_rx_reviewable(
    status: &PharmacyRxStatus,
    order_id: Option<Uuid>,
) -> Result<(), AppError> {
    let open = matches!(
        status,
        PharmacyRxStatus::PendingReview | PharmacyRxStatus::OnHold
    );
    if !open || order_id.is_some() {
        return Err(AppError::Conflict(
            "Prescription already reviewed or ordered".into(),
        ));
    }
    Ok(())
}

/// Rejects zero or negative quantities (`M2-6`).
pub(crate) fn ensure_positive_qty(qty: i32, label: &str) -> Result<(), AppError> {
    if qty <= 0 {
        return Err(AppError::BadRequest(format!(
            "{label} quantity must be > 0"
        )));
    }
    Ok(())
}

/// Rejects an empty list or any non-positive quantity (`M2-6`).
pub(crate) fn ensure_positive_quantities(
    quantities: impl IntoIterator<Item = i32>,
    label: &str,
) -> Result<(), AppError> {
    let mut empty = true;
    for qty in quantities {
        empty = false;
        ensure_positive_qty(qty, label)?;
    }
    if empty {
        return Err(AppError::BadRequest("At least one item is required".into()));
    }
    Ok(())
}

/// Computes the signed NDPS balance delta, rejecting invalid actions or quantities (`M2-6`).
pub(crate) fn ndps_register_delta(action: &str, qty: i32) -> Result<i64, AppError> {
    match action {
        "adjustment" if qty != 0 => Ok(i64::from(qty)),
        "receipt" if qty > 0 => Ok(i64::from(qty)),
        "dispensed" | "destroyed" | "transferred" if qty > 0 => Ok(-i64::from(qty)),
        "adjustment" | "receipt" | "dispensed" | "destroyed" | "transferred" => {
            Err(AppError::BadRequest("Invalid NDPS quantity".into()))
        }
        _ => Err(AppError::BadRequest("Invalid NDPS action".into())),
    }
}

/// Computes the signed delta for a manual pharmacy stock transaction (`M2-6`).
pub(crate) fn stock_transaction_delta(tx_type: &str, qty: i32) -> Result<i32, AppError> {
    match tx_type {
        "adjustment" if qty != 0 => Ok(qty),
        "receipt" | "return" if qty > 0 => Ok(qty),
        "issue" if qty > 0 => Ok(-qty),
        "adjustment" | "receipt" | "return" | "issue" => Err(AppError::BadRequest(
            "Invalid stock transaction quantity".into(),
        )),
        _ => Err(AppError::BadRequest("Invalid transaction_type".into())),
    }
}

/// Locks a catalog row `FOR UPDATE` and rejects controlled/NDPS drugs on manual stock tx (`M2-6`).
pub(crate) async fn ensure_non_controlled_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    catalog_item_id: Uuid,
) -> Result<(), AppError> {
    let is_controlled = sqlx::query_scalar!(
        "SELECT is_controlled FROM pharmacy_catalog \
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE",
        catalog_item_id,
        tenant_id,
    )
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(AppError::NotFound)?;
    if is_controlled {
        return Err(AppError::BadRequest(
            "Controlled drugs must use NDPS register".into(),
        ));
    }
    Ok(())
}

/// Locks the dispensed order item `FOR UPDATE` and sums prior non-rejected returns (`M2-2`).
pub(crate) async fn lock_return_item_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    order_item_id: Uuid,
) -> Result<(Option<Uuid>, String, i32, i32), AppError> {
    let item = sqlx::query!(
        "SELECT o.patient_id, o.status, oi.quantity FROM pharmacy_order_items oi \
         JOIN pharmacy_orders o ON o.id = oi.order_id AND o.tenant_id = oi.tenant_id \
         WHERE oi.id = $1 AND oi.tenant_id = $2 AND oi.removed_at IS NULL FOR UPDATE OF oi",
        order_item_id,
        tenant_id,
    )
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(AppError::NotFound)?;
    let returned: i32 = sqlx::query_scalar!(
        "SELECT COALESCE(SUM(quantity_returned), 0)::integer AS \"sum!\" FROM pharmacy_returns \
         WHERE order_item_id = $1 AND tenant_id = $2 AND status <> 'rejected' AND deleted_at IS NULL",
        order_item_id,
        tenant_id,
    )
    .fetch_one(&mut **tx)
    .await?;
    Ok((item.patient_id, item.status, item.quantity, returned))
}

/// Blocks requester self-approval or self-restock on pharmacy returns (`M2-2`).
pub(crate) fn ensure_return_not_self_approved(
    requested_by: Option<Uuid>,
    actor: Uuid,
    next_status: &str,
) -> Result<(), AppError> {
    if matches!(next_status, "approved" | "returned_to_stock") && requested_by == Some(actor) {
        return Err(AppError::ForbiddenReason(
            "Requester cannot self-approve return".into(),
        ));
    }
    Ok(())
}

/// Verifies NDPS step-up and authenticated witness before controlled quarantine destruction (`M2-3`).
pub(crate) async fn verify_ndps(
    state: &AppState,
    claims: &Claims,
    proof: &StepUpProof,
    client_ip: Option<Extension<ClientIp>>,
    ndps: bool,
    catalog_item_id: Uuid,
    body: &DestroyRequest,
) -> Result<(), AppError> {
    if !ndps {
        return Ok(());
    }
    require_step_up(state, proof, claims)?;
    let ip = client_ip.map(|Extension(ip)| ip.as_str());
    let input = NdpsWitnessInput {
        action: "destroyed",
        catalog_item_id,
        witnessed_by: body.witness_user_id,
        password: body.witness_password.as_ref(),
        ip: ip.as_deref(),
    };
    verify_ndps_witness(state, claims, &input).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pharmacy_safety_guards_enforce_rx_return_and_quantity_rules() {
        let (u1, u2) = (Uuid::new_v4(), Uuid::new_v4());
        assert!(ensure_rx_reviewable(&PharmacyRxStatus::PendingReview, None).is_ok());
        assert!(ensure_rx_reviewable(&PharmacyRxStatus::Approved, None).is_err());
        assert!(ensure_rx_reviewable(&PharmacyRxStatus::OnHold, Some(u1)).is_err());
        assert_eq!(ndps_register_delta("destroyed", 5).ok(), Some(-5));
        assert!(ndps_register_delta("destroyed", -5).is_err());
        assert!(ndps_register_delta("adjustment", 0).is_err());
        assert_eq!(stock_transaction_delta("issue", 4).ok(), Some(-4));
        assert!(stock_transaction_delta("issue", -4).is_err());
        assert!(ensure_positive_quantities([1, -1], "Item").is_err());
        assert!(ensure_positive_quantities([], "Item").is_err());
        assert!(ensure_return_not_self_approved(Some(u1), u1, "approved").is_err());
        assert!(ensure_return_not_self_approved(Some(u1), u2, "approved").is_ok());
    }
}
