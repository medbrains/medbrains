//! Per-record-type signing policies and active-signature invariants.

use medbrains_server_core::{error::AppError, middleware::auth::Claims};
use uuid::Uuid;

use super::{Locked, SignableType, already_signed};

/// Per-record-type secondary signature caps.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SigningPolicy {
    pub max_co_signers: u8,
    pub max_attestors: u8,
    pub allow_witness: bool,
    pub max_witnesses: u8,
}

impl SigningPolicy {
    /// Fail-closed policy permitting no secondary signatures.
    pub const NONE: Self = Self::new(0, 0, 0);

    /// Build a policy from `(max_co_signers, max_attestors, max_witnesses)`.
    const fn new(max_co_signers: u8, max_attestors: u8, max_witnesses: u8) -> Self {
        Self {
            max_co_signers,
            max_attestors,
            allow_witness: max_witnesses > 0,
            max_witnesses,
        }
    }

    /// Maximum active signatures permitted for `signer_role` (`0` = disallowed).
    #[must_use]
    pub fn max_for(self, signer_role: &str) -> u8 {
        match signer_role {
            "primary" => 1,
            "co_signer" => self.max_co_signers,
            "attestor" => self.max_attestors,
            "witness" if self.allow_witness => self.max_witnesses,
            _ => 0,
        }
    }
}

/// Explicit signing policy for a listed `record_type`, or `None` if unlisted.
#[must_use]
pub fn try_signing_policy(record_type: &str) -> Option<SigningPolicy> {
    let p = SigningPolicy::new;
    if matches!(
        record_type,
        "prescription" | "lab_report" | "radiology_report" | "order_basket" | "referral"
    ) {
        return Some(p(1, 0, 0));
    }
    Some(match record_type {
        "medical_certificate" | "vitals" | "icu_flowsheet" | "transfer_note" | "er_triage" => {
            p(1, 0, 0)
        }
        "discharge_summary" | "er_discharge_summary" | "operation_note" => p(2, 1, 0),
        "death_certificate" | "mlc_report" => p(2, 1, 2),
        "medication_administration" | "transfusion_record" | "bedside_transfusion" => p(1, 0, 1),
        "anaesthesia_record" => p(1, 1, 0),
        "dama_record" => p(1, 1, 2),
        "ot_safety_checklist" => p(2, 0, 1),
        _ => return None,
    })
}

/// Signing policy for `record_type`; unknown types fail closed.
#[must_use]
pub fn signing_policy(record_type: &str) -> SigningPolicy {
    try_signing_policy(record_type).unwrap_or(SigningPolicy::NONE)
}

/// Refuse a `signer_role` disallowed on `spec` (403).
///
/// # Errors
/// `ForbiddenReason` when the record type does not accept `signer_role`.
pub fn require_role_allowed(spec: &SignableType, signer_role: &str) -> Result<(), AppError> {
    if signer_role != "primary" && signing_policy(spec.record_type).max_for(signer_role) == 0 {
        let (label, role) = (spec.label.to_lowercase(), signer_role.replace('_', "-"));
        return Err(AppError::ForbiddenReason(format!(
            "A {label} does not accept {role} signatures."
        )));
    }
    Ok(())
}

/// Enforce duplicate-signer and per-role cap rules against active signatures.
///
/// # Errors
/// `Conflict` when `signer_user_id` already signed or the role cap is full.
pub(crate) fn check_active_signatures(
    spec: &SignableType,
    signer_role: &str,
    signer_user_id: Uuid,
    active: &[(Uuid, String)],
) -> Result<(), AppError> {
    let label = spec.label.to_lowercase();
    if active.iter().any(|(uid, _)| *uid == signer_user_id) {
        return Err(AppError::Conflict(format!(
            "You have already signed this {label}."
        )));
    }
    let cap = signing_policy(spec.record_type).max_for(signer_role);
    let count = active.iter().filter(|(_, r)| r == signer_role).count();
    if count >= usize::from(cap) {
        let role = signer_role.replace('_', "-");
        let msg =
            format!("This {label} already has the maximum number of {role} signatures ({cap}).");
        return Err(AppError::Conflict(msg));
    }
    Ok(())
}

/// Enforce signing-state invariants inside the locked `FOR UPDATE` transaction.
///
/// # Errors
/// `ForbiddenReason`, `Conflict`, or a database error.
pub(crate) async fn enforce_signing_state(
    tx: &mut sqlx::PgConnection,
    claims: &Claims,
    spec: &SignableType,
    signer_role: &str,
    record_id: Uuid,
    locked: &Locked,
) -> Result<(), AppError> {
    require_role_allowed(spec, signer_role)?;
    if signer_role == "primary" {
        return (!locked.signed)
            .then_some(())
            .ok_or_else(|| already_signed(spec));
    }
    if !locked.signed {
        let m = format!(
            "The primary author must sign this {} before co-signing.",
            spec.label.to_lowercase()
        );
        return Err(AppError::Conflict(m));
    }
    let sql = "SELECT signer_user_id, signer_role FROM signed_records \
               WHERE tenant_id = $1 AND record_type = $2 AND record_id = $3 AND deleted_at IS NULL \
                 AND ($4::uuid IS NULL OR id = $4 OR signed_at >= \
                      (SELECT signed_at FROM signed_records WHERE id = $4 AND tenant_id = $1))";
    let active: Vec<(Uuid, String)> = sqlx::query_as(sql)
        .bind(claims.tenant_id)
        .bind(spec.record_type)
        .bind(record_id)
        .bind(locked.signed_record_id)
        .fetch_all(&mut *tx)
        .await?;
    check_active_signatures(spec, signer_role, claims.sub, &active)
}

#[cfg(test)]
#[path = "policy_tests.rs"]
mod tests;
