//! Transactional ReBAC tuple writes so clinical mutations and their care-team
//! grants commit or roll back together (#5539).
//!
//! `relation_tuples` is the durable write-ahead store and SpiceDB outbox
//! (`spicedb_sync_status` defaults to `'pending'`), so inserting tuples inside
//! the admission transaction prevents half-made admissions while still syncing
//! to SpiceDB asynchronously.

use medbrains_authz::registry;
use medbrains_server_core::{error::AppError, middleware::auth::Claims};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::{AdmissionCareTeam, handoff::BILLING};

/// Parameters for a single transactional `relation_tuples` insert.
struct TupleGrant<'a> {
    object_type: &'a str,
    object_id: Uuid,
    relation: &'a str,
    subject_type: &'a str,
    subject_id: Uuid,
    reason: &'a str,
}

/// Insert a single explicit `relation_tuples` row inside `tx` after validating
/// the object type against the authorization registry.
async fn insert_tuple_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    grant: TupleGrant<'_>,
) -> Result<(), AppError> {
    let spec = registry::lookup(grant.object_type).ok_or_else(|| {
        AppError::Internal(format!("unknown authz object_type: {}", grant.object_type))
    })?;
    if spec.bypass_only {
        return Err(AppError::Internal(format!(
            "{} is bypass_only — explicit grants forbidden",
            grant.object_type
        )));
    }
    sqlx::query(
        "INSERT INTO relation_tuples ( \
             tuple_id, tenant_id, object_type, object_id, relation, \
             subject_type, subject_id, expires_at, granted_by, \
             granted_reason, source \
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8, $9, 'explicit')",
    )
    .bind(Uuid::new_v4())
    .bind(claims.tenant_id)
    .bind(grant.object_type)
    .bind(grant.object_id)
    .bind(grant.relation)
    .bind(grant.subject_type)
    .bind(grant.subject_id.to_string())
    .bind(claims.sub)
    .bind(grant.reason)
    .execute(&mut **tx)
    .await
    .map_err(|e| {
        AppError::Internal(format!(
            "{} {} authz grant failed: {e}",
            grant.object_type, grant.relation
        ))
    })?;
    Ok(())
}

/// Idempotently hand an encounter's patient to the hospital's billing department
/// inside the caller's transaction.
pub async fn hand_visit_to_billing_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    encounter_id: Uuid,
) -> Result<(), AppError> {
    let patient_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT patient_id FROM encounters WHERE id = $1 AND tenant_id = $2",
    )
    .bind(encounter_id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut **tx)
    .await?;
    let Some(patient_id) = patient_id else {
        return Ok(());
    };
    let department = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM departments \
          WHERE tenant_id = $1 AND code = $2 AND is_active AND deleted_at IS NULL \
          LIMIT 1",
    )
    .bind(claims.tenant_id)
    .bind(BILLING)
    .fetch_optional(&mut **tx)
    .await?;
    let Some(department) = department else {
        return Ok(());
    };
    let linked = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM relation_tuples \
          WHERE tenant_id = $1 AND object_type = 'patient' AND object_id = $2 \
            AND relation = 'dept_member' AND subject_type = 'department' AND subject_id = $3 \
            AND status = 'active')",
    )
    .bind(claims.tenant_id)
    .bind(patient_id)
    .bind(department.to_string())
    .fetch_one(&mut **tx)
    .await?;
    if linked {
        return Ok(());
    }
    let reason = format!("handoff:{BILLING}");
    insert_tuple_in_tx(
        tx,
        claims,
        TupleGrant {
            object_type: "patient",
            object_id: patient_id,
            relation: "dept_member",
            subject_type: "department",
            subject_id: department,
            reason: &reason,
        },
    )
    .await
}

/// Grant `owner` on `encounter_id` to the caller and hand its patient to billing
/// inside the caller's transaction.
pub async fn grant_encounter_owner_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    encounter_id: Uuid,
) -> Result<(), AppError> {
    insert_tuple_in_tx(
        tx,
        claims,
        TupleGrant {
            object_type: "encounter",
            object_id: encounter_id,
            relation: medbrains_authz::Relation::Owner.as_code(),
            subject_type: "user",
            subject_id: claims.sub,
            reason: "encounter_created",
        },
    )
    .await?;
    hand_visit_to_billing_in_tx(tx, claims, encounter_id).await
}

/// Write every care-team and billing handoff grant for an admission inside `tx`
/// so a grant failure rolls back the admission, bed assignment, and workflow
/// events atomically (#5539).
pub async fn grant_admission_care_team_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    team: AdmissionCareTeam,
) -> Result<(), AppError> {
    let objects = [
        ("encounter", team.encounter_id),
        ("admission", team.admission_id),
    ];
    if let Some(dept_id) = team.department_id {
        for (object_type, object_id) in objects {
            insert_tuple_in_tx(
                tx,
                claims,
                TupleGrant {
                    object_type,
                    object_id,
                    relation: "dept_member",
                    subject_type: "department",
                    subject_id: dept_id,
                    reason: "admission_department",
                },
            )
            .await?;
        }
    }
    for (object_type, object_id) in objects {
        insert_tuple_in_tx(
            tx,
            claims,
            TupleGrant {
                object_type,
                object_id,
                relation: medbrains_authz::Relation::AttendingPhysician.as_code(),
                subject_type: "user",
                subject_id: team.admitting_doctor_id,
                reason: "admission_attending",
            },
        )
        .await?;
    }
    if let Some(ward_id) = team.ward_id {
        let ward_dept = sqlx::query_scalar::<_, Option<Uuid>>(
            "SELECT department_id FROM wards WHERE id = $1 AND tenant_id = $2",
        )
        .bind(ward_id)
        .bind(claims.tenant_id)
        .fetch_optional(&mut **tx)
        .await?
        .flatten();
        if let Some(dept) = ward_dept {
            insert_tuple_in_tx(
                tx,
                claims,
                TupleGrant {
                    object_type: "admission",
                    object_id: team.admission_id,
                    relation: "ward_member",
                    subject_type: "department",
                    subject_id: dept,
                    reason: "admission_ward",
                },
            )
            .await?;
        }
    }
    hand_visit_to_billing_in_tx(tx, claims, team.encounter_id).await
}

/// Grant ER encounter ownership and admission care-team tuples atomically inside `tx` (#5539).
pub async fn grant_er_admission_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    team: AdmissionCareTeam,
) -> Result<(), AppError> {
    grant_encounter_owner_in_tx(tx, claims, team.encounter_id).await?;
    grant_admission_care_team_in_tx(tx, claims, team).await
}
