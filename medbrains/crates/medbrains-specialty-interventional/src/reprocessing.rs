//! Endoscope reprocessing infection-control status transitions.

use axum::{Extension, Json, extract::State};
use medbrains_core::permissions;
use medbrains_core::specialty::endoscopy::EndoscopyReprocessing;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};

use crate::{CreateReprocessingRequest, require_permission};

/// Resolve an optional leak-test flag fail-closed (`None` defaults to `false`).
///
/// Never assume an omitted leak-test result passed: releasing an untested or
/// leaking endoscope risks cross-patient infection.
const fn resolve_leak_test_passed(leak_test_passed: Option<bool>) -> bool {
    match leak_test_passed {
        Some(passed) => passed,
        None => false,
    }
}

/// Determine endoscope status after a reprocessing record.
///
/// A scope is returned to `available` only when both leak testing and high-level
/// disinfection (`hld_result == "pass"`) succeed; any failure quarantines the
/// scope to prevent cross-patient contamination.
fn scope_status_after_reprocessing(leak_test_passed: bool, hld_result: &str) -> &'static str {
    if !leak_test_passed || hld_result == "fail" {
        "quarantine"
    } else if hld_result == "pass" {
        "available"
    } else {
        "reprocessing"
    }
}

/// Record an endoscope reprocessing cycle and update the scope's safety status.
pub async fn create_reprocessing(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<CreateReprocessingRequest>,
) -> Result<Json<EndoscopyReprocessing>, AppError> {
    require_permission(
        &claims,
        permissions::specialty::endoscopy::reprocessing::MANAGE,
    )?;
    medbrains_server_core::middleware::entitlement::require_module_enabled(
        &state.db,
        claims.tenant_id,
        "endoscopy",
    )
    .await?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let leak_test_passed = resolve_leak_test_passed(body.leak_test_passed);
    let hld_result = body.hld_result.as_deref().unwrap_or("pending");

    let row = sqlx::query_as::<_, EndoscopyReprocessing>(
        "INSERT INTO endoscopy_reprocessing \
         (tenant_id, scope_id, procedure_id, leak_test_passed, hld_chemical, \
          hld_concentration, hld_soak_minutes, hld_temperature, hld_result, \
          reprocessed_by, notes) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, \
                 $9::hld_result, $10, $11) \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(body.scope_id)
    .bind(body.procedure_id)
    .bind(leak_test_passed)
    .bind(&body.hld_chemical)
    .bind(body.hld_concentration)
    .bind(body.hld_soak_minutes)
    .bind(body.hld_temperature)
    .bind(hld_result)
    .bind(claims.sub)
    .bind(&body.notes)
    .fetch_one(&mut *tx)
    .await?;

    // Only release the scope as available when both leak test and HLD pass.
    let next_status = scope_status_after_reprocessing(leak_test_passed, hld_result);
    if next_status == "available" {
        sqlx::query(
            "UPDATE endoscopy_scopes SET \
             last_hld_at = now(), \
             total_uses = total_uses + 1, \
             status = 'available'::scope_status \
             WHERE id = $1 AND tenant_id = $2",
        )
        .bind(body.scope_id)
        .bind(claims.tenant_id)
        .execute(&mut *tx)
        .await?;
    } else {
        sqlx::query(
            "UPDATE endoscopy_scopes SET \
             status = $2::scope_status \
             WHERE id = $1 AND tenant_id = $3",
        )
        .bind(body.scope_id)
        .bind(next_status)
        .bind(claims.tenant_id)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;
    Ok(Json(row))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::{resolve_leak_test_passed, scope_status_after_reprocessing};

    #[test]
    fn omitted_leak_test_defaults_fail_closed_to_quarantine() {
        let passed = resolve_leak_test_passed(None);
        assert!(!passed);
        assert_eq!(
            scope_status_after_reprocessing(passed, "pass"),
            "quarantine"
        );
    }

    #[test]
    fn failed_leak_test_quarantines_scope_even_if_hld_passed() {
        assert_eq!(scope_status_after_reprocessing(false, "pass"), "quarantine");
        assert_eq!(
            scope_status_after_reprocessing(false, "pending"),
            "quarantine"
        );
    }

    #[test]
    fn failed_hld_quarantines_scope() {
        assert_eq!(scope_status_after_reprocessing(true, "fail"), "quarantine");
    }

    #[test]
    fn pending_hld_keeps_scope_in_reprocessing() {
        assert_eq!(
            scope_status_after_reprocessing(true, "pending"),
            "reprocessing"
        );
    }

    #[test]
    fn passed_leak_and_hld_releases_scope_available() {
        assert_eq!(scope_status_after_reprocessing(true, "pass"), "available");
    }
}
