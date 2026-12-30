//! Transactional ReBAC tuple writes so clinical mutations and their care-team
//! grants commit or roll back together (#5539).

use medbrains_authz::registry;
use medbrains_server_core::{error::AppError, middleware::auth::Claims};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::{AdmissionCareTeam, handoff::BILLING};

/// `(object_type, object_id, relation, subject_type, subject_id, reason)`.
struct Grant<'a>(&'a str, Uuid, &'a str, &'a str, Uuid, &'a str);

/// Insert a single explicit `relation_tuples` row inside `tx`.
async fn insert_tuple_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    Grant(ot, oid, rel, st, sid, reason): Grant<'_>,
) -> Result<(), AppError> {
    let spec = registry::lookup(ot)
        .ok_or_else(|| AppError::Internal(format!("unknown authz object_type: {ot}")))?;
    if spec.bypass_only {
        return Err(AppError::Internal(format!(
            "{ot} is bypass_only — explicit grants forbidden"
        )));
    }
    sqlx::query(
        "INSERT INTO relation_tuples ( \
             tuple_id, tenant_id, object_type, object_id, relation, \
             subject_type, subject_id, expires_at, granted_by, granted_reason, source \
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8, $9, 'explicit')",
    )
    .bind(Uuid::new_v4())
    .bind(claims.tenant_id)
    .bind(ot)
    .bind(oid)
    .bind(rel)
    .bind(st)
    .bind(sid.to_string())
    .bind(claims.sub)
    .bind(reason)
    .execute(&mut **tx)
    .await
    .map_err(|e| AppError::Internal(format!("{ot} {rel} authz grant failed: {e}")))?;
    Ok(())
}

/// Idempotently hand an encounter's patient to the billing department inside `tx`.
pub async fn hand_visit_to_billing_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    encounter_id: Uuid,
) -> Result<(), AppError> {
    let ids = sqlx::query_as::<_, (Uuid, Uuid)>(
        "SELECT e.patient_id, d.id FROM encounters e \
          JOIN departments d ON d.tenant_id = e.tenant_id \
           AND d.code = $3 AND d.is_active AND d.deleted_at IS NULL \
         WHERE e.id = $1 AND e.tenant_id = $2 LIMIT 1",
    )
    .bind(encounter_id)
    .bind(claims.tenant_id)
    .bind(BILLING)
    .fetch_optional(&mut **tx)
    .await?;
    let Some((patient_id, department)) = ids else {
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
    let g = Grant(
        "patient",
        patient_id,
        "dept_member",
        "department",
        department,
        &reason,
    );
    insert_tuple_in_tx(tx, claims, g).await
}

/// Grant `owner` on `encounter_id` to the caller and hand its patient to billing inside `tx`.
pub async fn grant_encounter_owner_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    claims: &Claims,
    encounter_id: Uuid,
) -> Result<(), AppError> {
    let rel = medbrains_authz::Relation::Owner.as_code();
    let g = Grant(
        "encounter",
        encounter_id,
        rel,
        "user",
        claims.sub,
        "encounter_created",
    );
    insert_tuple_in_tx(tx, claims, g).await?;
    hand_visit_to_billing_in_tx(tx, claims, encounter_id).await
}

/// Write every care-team and billing handoff grant for an admission inside `tx` (#5539).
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
        for (ot, oid) in objects {
            let g = Grant(
                ot,
                oid,
                "dept_member",
                "department",
                dept_id,
                "admission_department",
            );
            insert_tuple_in_tx(tx, claims, g).await?;
        }
    }
    let att = medbrains_authz::Relation::AttendingPhysician.as_code();
    for (ot, oid) in objects {
        let g = Grant(
            ot,
            oid,
            att,
            "user",
            team.admitting_doctor_id,
            "admission_attending",
        );
        insert_tuple_in_tx(tx, claims, g).await?;
    }
    if let Some(ward_id) = team.ward_id {
        let dept = sqlx::query_scalar::<_, Option<Uuid>>(
            "SELECT department_id FROM wards WHERE id = $1 AND tenant_id = $2",
        )
        .bind(ward_id)
        .bind(claims.tenant_id)
        .fetch_optional(&mut **tx)
        .await?
        .flatten();
        if let Some(d) = dept {
            let g = Grant(
                "admission",
                team.admission_id,
                "ward_member",
                "department",
                d,
                "admission_ward",
            );
            insert_tuple_in_tx(tx, claims, g).await?;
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
