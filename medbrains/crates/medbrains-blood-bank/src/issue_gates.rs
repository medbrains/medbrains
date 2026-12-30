//! The refusals that stand between a unit and a vein.
//!
//! Issue: a red-cell unit goes to a patient only on a compatible crossmatch
//! for that patient and that unit, grouped on the crossmatch sample to match
//! the record, except an uncrossmatched O-negative unit released in an
//! emergency by someone holding the override permission, with a reason, on
//! the audit log. The donor's side of the needle is `donor_eligibility`.
//!
//! Every refusal is audited too — a blocked attempt is the near miss the
//! haemovigilance committee wants to see.

use medbrains_core::blood_bank::CrossmatchRequest;
use serde_json::json;
use uuid::Uuid;

use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};

/// Write a refusal to the audit log in its own transaction (the request's
/// own one is rolled back) and hand the error back. A failure to audit is
/// logged, never allowed to turn the safety refusal into something else.
pub(crate) async fn audited(
    state: &AppState,
    claims: &Claims,
    action: &str,
    entity_id: Option<Uuid>,
    err: AppError,
) -> AppError {
    let message = err.to_string();
    let written = async {
        let mut tx = state.db.begin().await?;
        medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
        medbrains_db::audit::AuditLogger::log(
            &mut tx,
            &medbrains_db::audit::AuditEntry {
                tenant_id: claims.tenant_id,
                user_id: Some(claims.sub),
                action,
                entity_type: "blood_bank",
                entity_id,
                old_values: None,
                new_values: Some(&json!({ "refused": message })),
                ip_address: None,
            },
        )
        .await?;
        tx.commit().await?;
        Ok::<(), AppError>(())
    }
    .await;
    if let Err(audit_err) = written {
        tracing::error!(action, error = %audit_err, "blood bank refusal could not be audited");
    }
    err
}

/// Red-cell-containing components are crossmatched; plasma, platelets and
/// cryoprecipitate are issued on ABO group alone.
#[must_use]
pub fn requires_crossmatch(component_type: &str) -> bool {
    matches!(component_type, "whole_blood" | "prbc" | "granulocytes")
}

/// A compatible crossmatch for this patient and this unit, tested within the
/// last 72 hours (antibodies can form after that).
pub(crate) async fn find_valid_crossmatch(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    patient_id: Uuid,
    component_id: Uuid,
) -> Result<Option<Uuid>, AppError> {
    Ok(sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM crossmatch_requests \
          WHERE tenant_id = $1 AND patient_id = $2 AND component_id = $3 \
            AND status IN ('compatible', 'issued') \
            AND tested_at >= now() - interval '72 hours' AND deleted_at IS NULL \
          ORDER BY tested_at DESC LIMIT 1",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .bind(component_id)
    .fetch_optional(&mut **tx)
    .await?)
}

/// Resolve and validate the crossmatch for a transfusion: an explicit `requested_id` must belong
/// to this tenant, patient, and blood unit, be `compatible`/`issued`, and be tested within 72h.
pub(crate) async fn resolve_valid_crossmatch(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    requested_id: Option<Uuid>,
    patient_id: Uuid,
    component_id: Uuid,
) -> Result<Option<Uuid>, AppError> {
    let Some(id) = requested_id else {
        return find_valid_crossmatch(tx, tenant_id, patient_id, component_id).await;
    };
    Ok(sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM crossmatch_requests \
          WHERE id = $1 AND tenant_id = $2 AND patient_id = $3 AND component_id = $4 \
            AND status IN ('compatible', 'issued') \
            AND tested_at >= now() - interval '72 hours' AND deleted_at IS NULL",
    )
    .bind(id)
    .bind(tenant_id)
    .bind(patient_id)
    .bind(component_id)
    .fetch_optional(&mut **tx)
    .await?)
}

/// Why an emergency uncrossmatched release cannot go ahead, or `None`.
/// The permission is checked by the caller; this is the clinical rule.
#[must_use]
pub fn emergency_release_refusal(unit_group: &str, reason: Option<&str>) -> Option<String> {
    if reason.is_none_or(|r| r.trim().is_empty()) {
        return Some(
            "An emergency uncrossmatched release needs a written reason (the clinical emergency \
             and the requesting doctor)."
                .to_owned(),
        );
    }
    (unit_group != "o_negative").then(|| {
        "Emergency uncrossmatched release is O-negative only. Choose an O-negative unit, or \
         wait for the crossmatch."
            .to_owned()
    })
}

/// One spelling for a group: "A+" from a label, "a_positive" from the enum.
fn canonical_group(group: &str) -> Option<&'static str> {
    match group.trim().to_ascii_lowercase().replace(' ', "").as_str() {
        "a+" | "a_positive" => Some("a_positive"),
        "a-" | "a_negative" => Some("a_negative"),
        "b+" | "b_positive" => Some("b_positive"),
        "b-" | "b_negative" => Some("b_negative"),
        "ab+" | "ab_positive" => Some("ab_positive"),
        "ab-" | "ab_negative" => Some("ab_negative"),
        "o+" | "o_positive" => Some("o_positive"),
        "o-" | "o_negative" => Some("o_negative"),
        _ => None,
    }
}

/// Re-grouping before red cells (AABB/NABH): the ABO/Rh found on the
/// crossmatch sample must be a real group and must match the patient's
/// recorded group. A discrepancy is a wrong-blood-in-tube until proved
/// otherwise.
#[must_use]
pub fn regrouping_refusal(sample_group: &str, recorded_group: &str) -> Option<String> {
    let Some(sample) = canonical_group(sample_group) else {
        return Some(
            "The crossmatch sample has no ABO/Rh grouping. Group the patient on the crossmatch \
             sample before issuing red cells."
                .to_owned(),
        );
    };
    (canonical_group(recorded_group) != Some(sample)).then(|| {
        format!(
            "Group discrepancy: the crossmatch sample groups as {sample_group}, the patient's \
             record says {recorded_group}. Do not issue. Draw a fresh sample and regroup."
        )
    })
}

/// Whether a crossmatch update starts the 72-hour specimen validity clock (D&C Part XII-B).
///
/// `tested_at` is stamped once when compatibility testing finishes (`compatible` or
/// `incompatible`) and must never reset on later edits such as tying a unit or issuing.
#[must_use]
pub fn should_stamp_tested_at(next_status: Option<&str>, already_tested: bool) -> bool {
    !already_tested && matches!(next_status, Some("compatible" | "incompatible"))
}

/// Clinical refusal reason for an invalid crossmatch status or result transition.
#[must_use]
pub fn xm_refusal(cur: &str, next: Option<&str>, res: Option<&str>) -> Option<&'static str> {
    if matches!(cur, "incompatible" | "issued" | "cancelled") {
        return Some("Crossmatch is final; create a new crossmatch.");
    }
    let ok = match next {
        None | Some("cancelled") => true,
        Some(t) if t == cur => true,
        Some("testing") => cur == "requested",
        Some("compatible" | "incompatible") => matches!(cur, "requested" | "testing"),
        Some("issued") => cur == "compatible",
        _ => false,
    };
    if !ok {
        return Some("Invalid crossmatch status transition.");
    }
    let bad = res.is_some_and(|r| r.trim().eq_ignore_ascii_case("incompatible"));
    (bad && (next == Some("compatible") || (next.is_none() && cur == "compatible")))
        .then_some("Crossmatch 'compatible' conflicts with 'incompatible' result.")
}

/// Update a crossmatch request under row lock, rejecting terminal flips and stamping `tested_at`
/// only on the first test outcome.
pub(crate) async fn apply_crossmatch_update(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    id: Uuid,
    body: &crate::UpdateCrossmatchRequest,
) -> Result<CrossmatchRequest, AppError> {
    let lq = "SELECT status::text, component_type::text FROM crossmatch_requests WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL FOR UPDATE";
    let (cur, req_type) = sqlx::query_as::<_, (String, String)>(lq)
        .bind(id)
        .bind(tenant_id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(AppError::NotFound)?;
    if let Some(m) = xm_refusal(&cur, body.status.as_deref(), body.result.as_deref()) {
        return Err(AppError::Conflict(m.into()));
    }
    if let Some(cid) = body.component_id {
        let cq = "SELECT EXISTS(SELECT 1 FROM blood_components WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL AND expiry_at>now() AND status::text=ANY($3) AND component_type::text=$4)";
        let q = sqlx::query_scalar::<_, bool>(cq).bind(cid).bind(tenant_id);
        if !q
            .bind(&crate::RELEASED_STATUSES[..])
            .bind(&req_type)
            .fetch_one(&mut **tx)
            .await?
        {
            return Err(AppError::Conflict(
                "Blood unit cannot be crossmatched (must be unexpired, released, and match the requested component type).".into(),
            ));
        }
    }
    let is_test_outcome = should_stamp_tested_at(body.status.as_deref(), false);
    sqlx::query_as::<_, CrossmatchRequest>(
        "UPDATE crossmatch_requests SET \
           status = COALESCE($1::crossmatch_status, status), \
           result = COALESCE($2, result), component_id = COALESCE($3, component_id), \
           tested_by = CASE WHEN $4 AND tested_at IS NULL THEN $5 ELSE tested_by END, \
           tested_at = CASE WHEN $4 AND tested_at IS NULL THEN now() ELSE tested_at END, \
           updated_at = now() \
         WHERE id = $6 AND tenant_id = $7 AND deleted_at IS NULL RETURNING *",
    )
    .bind(&body.status)
    .bind(&body.result)
    .bind(body.component_id)
    .bind(is_test_outcome)
    .bind(user_id)
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(AppError::NotFound)
}

#[cfg(test)]
mod tests {
    use super::{
        emergency_release_refusal, regrouping_refusal, requires_crossmatch, should_stamp_tested_at,
    };

    #[test]
    fn emergency_release_is_o_negative_with_a_reason_only() {
        assert!(emergency_release_refusal("o_negative", Some("PPH, Dr Rao")).is_none());
        assert!(emergency_release_refusal("o_positive", Some("PPH")).is_some());
        assert!(emergency_release_refusal("o_negative", Some("  ")).is_some());
        assert!(requires_crossmatch("prbc") && !requires_crossmatch("ffp"));
    }

    #[test]
    fn regrouping_blocks_a_discrepancy_or_an_ungrouped_sample() {
        assert!(regrouping_refusal("a_positive", "A+").is_none());
        assert!(regrouping_refusal("b_positive", "a_positive").is_some());
        assert!(regrouping_refusal("unknown", "a_positive").is_some());
    }

    /// Proves `tested_at` stamps only when testing finishes and never resets on later edits.
    #[test]
    fn tested_at_stamps_only_on_first_test_result() {
        assert!(!should_stamp_tested_at(Some("testing"), false));
        assert!(!should_stamp_tested_at(None, false));
        assert!(!should_stamp_tested_at(Some("cancelled"), false));
        assert!(should_stamp_tested_at(Some("compatible"), false));
        assert!(should_stamp_tested_at(Some("incompatible"), false));
        assert!(!should_stamp_tested_at(None, true));
        assert!(!should_stamp_tested_at(Some("compatible"), true));
        assert!(!should_stamp_tested_at(Some("issued"), true));
    }
}
