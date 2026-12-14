//! Integration tests for migrations 1533/1534: core clinical foreign key constraints (#5964).

use crate::common;
use uuid::Uuid;

/// Asserts that a SQL execution fails with PostgreSQL `foreign_key_violation` (`23503`).
fn assert_fk_violation(res: Result<sqlx::postgres::PgQueryResult, sqlx::Error>, label: &str) {
    let err = res.expect_err(&format!("{label}: expected foreign_key_violation"));
    let code = err
        .as_database_error()
        .and_then(|e| e.code().map(|c| c.into_owned()));
    assert_eq!(code.as_deref(), Some("23503"), "{label}: got {err:?}");
}

/// Inserts a patient, encounter, and admission for positive FK checks.
async fn seed_clinical_parents(
    db: &sqlx::PgPool,
    tenant_id: Uuid,
    doctor_id: Uuid,
) -> (Uuid, Uuid, Uuid) {
    let patient_id: Uuid = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, first_name, last_name, gender, phone, uhid) \
         VALUES ($1, 'FK', 'Patient', 'male', '9000000003', $2) RETURNING id",
    )
    .bind(tenant_id)
    .bind(format!("FK-{}", Uuid::new_v4().simple()))
    .fetch_one(db)
    .await
    .expect("seed patient");

    let encounter_id: Uuid = sqlx::query_scalar(
        "INSERT INTO encounters (tenant_id, patient_id, encounter_type) \
         VALUES ($1, $2, 'opd') RETURNING id",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .fetch_one(db)
    .await
    .expect("seed encounter");

    let admission_id: Uuid = sqlx::query_scalar(
        "INSERT INTO admissions (tenant_id, patient_id, encounter_id, admitting_doctor, admission_number, status) \
         VALUES ($1, $2, $3, $4, $5, 'admitted') RETURNING id",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .bind(encounter_id)
    .bind(doctor_id)
    .bind(format!("ADM-{}", Uuid::new_v4().simple()))
    .fetch_one(db)
    .await
    .expect("seed admission");

    (patient_id, encounter_id, admission_id)
}

/// Verify core clinical FKs reject orphan IDs (`23503`) and accept valid parents.
#[tokio::test]
async fn clinical_core_foreign_keys_reject_orphans_and_accept_valid_parents() {
    let app = common::spawn_app().await;
    let (tid, admin_id): (Uuid, Uuid) =
        sqlx::query_as("SELECT tenant_id, id FROM users WHERE username = 'admin'")
            .fetch_one(&app.db)
            .await
            .expect("tenant");
    let fake = Uuid::new_v4();
    let mut conn = medbrains_db::pool::tenant_conn(&app.db, &tid)
        .await
        .expect("tenant conn");

    assert_fk_violation(
        sqlx::query(
            "INSERT INTO encounter_diagnoses (tenant_id, encounter_id, icd_code) \
             VALUES ($1, $2, 'J06.9')",
        )
        .bind(tid)
        .bind(fake)
        .execute(&mut *conn)
        .await,
        "encounter_diagnoses.encounter_id",
    );

    assert_fk_violation(
        sqlx::query("INSERT INTO transfusions (tenant_id, admission_id) VALUES ($1, $2)")
            .bind(tid)
            .bind(fake)
            .execute(&mut *conn)
            .await,
        "transfusions.admission_id",
    );

    assert_fk_violation(
        sqlx::query("INSERT INTO death_records (tenant_id, patient_id) VALUES ($1, $2)")
            .bind(tid)
            .bind(fake)
            .execute(&mut *conn)
            .await,
        "death_records.patient_id",
    );

    assert_fk_violation(
        sqlx::query("INSERT INTO blood_requests (tenant_id, patient_id) VALUES ($1, $2)")
            .bind(tid)
            .bind(fake)
            .execute(&mut *conn)
            .await,
        "blood_requests.patient_id",
    );

    assert_fk_violation(
        sqlx::query(
            "INSERT INTO code_blue_events (tenant_id, patient_id, location) \
             VALUES ($1, $2, 'Ward 1')",
        )
        .bind(tid)
        .bind(fake)
        .execute(&mut *conn)
        .await,
        "code_blue_events.patient_id",
    );

    let (patient_id, encounter_id, admission_id) =
        seed_clinical_parents(&app.db, tid, admin_id).await;

    assert_fk_violation(
        sqlx::query(
            "INSERT INTO er_visits (tenant_id, patient_id, visit_number, encounter_id) \
             VALUES ($1, $2, 'ER-FK-BAD', $3)",
        )
        .bind(tid)
        .bind(patient_id)
        .bind(fake)
        .execute(&mut *conn)
        .await,
        "er_visits.encounter_id",
    );

    sqlx::query(
        "INSERT INTO encounter_diagnoses (tenant_id, encounter_id, icd_code) \
         VALUES ($1, $2, 'J06.9')",
    )
    .bind(tid)
    .bind(encounter_id)
    .execute(&mut *conn)
    .await
    .expect("valid encounter_diagnoses");

    sqlx::query("INSERT INTO transfusions (tenant_id, admission_id) VALUES ($1, $2)")
        .bind(tid)
        .bind(admission_id)
        .execute(&mut *conn)
        .await
        .expect("valid transfusion");

    sqlx::query("INSERT INTO death_records (tenant_id, patient_id) VALUES ($1, $2)")
        .bind(tid)
        .bind(patient_id)
        .execute(&mut *conn)
        .await
        .expect("valid death_record");

    sqlx::query(
        "INSERT INTO er_visits (tenant_id, patient_id, visit_number, encounter_id, admission_id) \
         VALUES ($1, $2, 'ER-FK-OK', $3, $4)",
    )
    .bind(tid)
    .bind(patient_id)
    .bind(encounter_id)
    .bind(admission_id)
    .execute(&mut *conn)
    .await
    .expect("valid er_visit");
}
