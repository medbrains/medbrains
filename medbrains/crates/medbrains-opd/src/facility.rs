//! Facility resolution and lookup for encounters (MB-205, PR 4a).

use medbrains_kernel as kernel;
use medbrains_server_core::{error::AppError, middleware::auth::Claims};
use uuid::Uuid;

/// Clinical facility types that can host patient encounters (closed list).
#[rustfmt::skip]
pub const CANDIDATE_CLINICAL_FACILITY_TYPES: &[&str] = &[
    "main_hospital", "ayush_hospital", "dialysis_center", "trauma_center", "burn_center",
    "rehabilitation_center", "palliative_care", "psychiatric_hospital", "eye_hospital",
    "maternity_hospital", "pediatric_hospital", "cancer_center", "cardiac_center",
    "neuro_center", "ortho_center", "day_care_center", "diagnostic_center",
    "telemedicine_hub", "community_health_center", "primary_health_center",
    "sub_center", "urban_health_center", "mobile_health_unit",
];

/// Facility metadata loaded for an encounter (seeds future `RuleCtx::for_encounter`).
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct EncounterFacility {
    pub facility_id: Uuid,
    pub facility_source: Option<String>,
    pub state_id: Option<Uuid>,
    pub district_id: Option<Uuid>,
    pub facility_type: String,
}

/// Lists active, live clinical facilities for `tenant_id`.
async fn candidate_facilities(
    tx: &mut sqlx::PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<Uuid>, AppError> {
    let ids = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM facilities WHERE tenant_id = $1 AND deleted_at IS NULL \
         AND is_active = true AND status = 'active'::facility_status AND facility_type::text = ANY($2)",
    )
    .bind(tenant_id)
    .bind(CANDIDATE_CLINICAL_FACILITY_TYPES)
    .fetch_all(&mut *tx)
    .await?;
    Ok(ids)
}

/// Lists active live facility assignments (`(facility_id, is_primary)`) for a user.
async fn user_assignments(
    tx: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    user_id: Uuid,
) -> Result<Vec<(Uuid, bool)>, AppError> {
    let rows = sqlx::query_as::<_, (Uuid, bool)>(
        "SELECT ufa.facility_id, ufa.is_primary FROM user_facility_assignments ufa \
         JOIN facilities f ON f.id = ufa.facility_id AND f.tenant_id = ufa.tenant_id \
         WHERE ufa.tenant_id = $1 AND ufa.user_id = $2 AND ufa.deleted_at IS NULL \
           AND f.deleted_at IS NULL AND f.is_active = true \
           AND f.status = 'active'::facility_status AND f.facility_type::text = ANY($3)",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(CANDIDATE_CLINICAL_FACILITY_TYPES)
    .fetch_all(&mut *tx)
    .await?;
    Ok(rows)
}

/// Resolves `(facility_id, facility_source)` for a new encounter.
///
/// Explicit picks must be a live candidate clinical facility; non-bypass users
/// with facility assignments get `404` for any facility outside their assignments.
/// Omitted picks default to a sole candidate facility, else a sole/primary assignment.
pub async fn resolve_for_encounter(
    tx: &mut sqlx::PgConnection,
    claims: &Claims,
    requested: Option<Uuid>,
) -> Result<(Option<Uuid>, Option<&'static str>), AppError> {
    let candidates = candidate_facilities(&mut *tx, claims.tenant_id).await?;
    let assigned = user_assignments(&mut *tx, claims.tenant_id, claims.sub).await?;

    if let Some(fid) = requested {
        let bypass = kernel::authz::is_bypass_role(claims);
        let outside = !bypass && !assigned.is_empty() && !assigned.iter().any(|(id, _)| *id == fid);
        if !candidates.contains(&fid) || outside {
            return Err(AppError::NotFound);
        }
        return Ok((Some(fid), Some("recorded")));
    }

    if candidates.len() == 1 {
        return Ok((Some(candidates[0]), Some("recorded")));
    }
    if assigned.len() == 1 {
        return Ok((Some(assigned[0].0), Some("recorded")));
    }
    if let Some((fid, _)) = assigned.iter().find(|(_, primary)| *primary) {
        return Ok((Some(*fid), Some("recorded")));
    }
    Ok((None, None))
}

/// Loads the recorded facility and geography for an encounter (`None` when unrecorded).
pub async fn encounter_facility(
    tx: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
) -> Result<Option<EncounterFacility>, AppError> {
    let row = sqlx::query_as::<_, EncounterFacility>(
        "SELECT e.facility_id, e.facility_source, f.state_id, f.district_id, \
                f.facility_type::text AS facility_type \
         FROM encounters e JOIN facilities f ON f.id = e.facility_id AND f.tenant_id = e.tenant_id \
         WHERE e.id = $1 AND e.tenant_id = $2 AND e.facility_id IS NOT NULL",
    )
    .bind(encounter_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?;
    Ok(row)
}
