//! Regression tests for #5968: database-level Aadhaar CHECK constraints,
//! AEAD-sealed `psychometric_tests.raw_data_encrypted` enforcement, and
//! schema-level `phi:` column markers.

use crate::common;
use uuid::Uuid;

/// Verify DB-level CHECK constraints refuse raw 12-digit Aadhaar numbers and
/// plaintext psychometric JSON, while `pg_description` records `phi:` markers.
#[tokio::test]
async fn db_enforces_masked_aadhaar_sealed_psychometric_data_and_phi_markers() {
    let app = common::spawn_app().await;
    let (tenant, admin_id): (Uuid, Uuid) =
        sqlx::query_as("SELECT tenant_id, id FROM users WHERE username = 'admin'")
            .fetch_one(&app.db)
            .await
            .expect("tenant");
    let tag = &Uuid::new_v4().simple().to_string()[..8];
    let patient: Uuid = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
         VALUES ($1, $2, 'Phi', 'Guard', 'female', '9000000009') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("PHI{tag}"))
    .fetch_one(&app.db)
    .await
    .expect("patient");

    // 1. Raw 12-digit Aadhaar on patient_identifiers is rejected with 23514.
    let bad_pi = sqlx::query(
        "INSERT INTO patient_identifiers (tenant_id, patient_id, id_type, id_number) \
         VALUES ($1, $2, 'aadhaar', '234567890123')",
    )
    .bind(tenant)
    .bind(patient)
    .execute(&app.db)
    .await
    .expect_err("raw aadhaar on patient_identifiers must fail");
    assert_eq!(
        bad_pi.as_database_error().and_then(|d| d.code()).as_deref(),
        Some("23514")
    );

    // Masked Aadhaar on patient_identifiers succeeds.
    sqlx::query(
        "INSERT INTO patient_identifiers (tenant_id, patient_id, id_type, id_number) \
         VALUES ($1, $2, 'aadhaar', 'XXXX-XXXX-0123')",
    )
    .bind(tenant)
    .bind(patient)
    .execute(&app.db)
    .await
    .expect("masked aadhaar succeeds");

    // 2. Plaintext JSON in psychometric_tests.raw_data_encrypted is rejected (23514).
    let bad_psych = sqlx::query(
        "INSERT INTO psychometric_tests \
         (tenant_id, patient_id, test_name, raw_data_encrypted, administered_by) \
         VALUES ($1, $2, 'MMPI', '{\"score\": 99}'::jsonb, $3)",
    )
    .bind(tenant)
    .bind(patient)
    .bind(admin_id)
    .execute(&app.db)
    .await
    .expect_err("plaintext psychometric raw_data must fail");
    assert_eq!(
        bad_psych
            .as_database_error()
            .and_then(|d| d.code())
            .as_deref(),
        Some("23514")
    );

    // Sealed envelope succeeds.
    sqlx::query(
        "INSERT INTO psychometric_tests \
         (tenant_id, patient_id, test_name, raw_data_encrypted, administered_by) \
         VALUES ($1, $2, 'MMPI', '{\"sealed_v1\": \"deadbeef\"}'::jsonb, $3)",
    )
    .bind(tenant)
    .bind(patient)
    .bind(admin_id)
    .execute(&app.db)
    .await
    .expect("sealed psychometric raw_data succeeds");

    // 3. Schema-level PHI column markers exist in pg_description.
    for (tbl, col) in [
        ("patients", "first_name"),
        ("patient_identifiers", "id_number"),
        ("employees", "aadhaar_number"),
        ("psychometric_tests", "raw_data_encrypted"),
        ("patient_clinical_notes", "text"),
    ] {
        let comment: Option<String> = sqlx::query_scalar(
            "SELECT col_description(to_regclass('public.' || $1), a.attnum) \
               FROM pg_attribute a \
              WHERE a.attrelid = to_regclass('public.' || $1) AND a.attname = $2",
        )
        .bind(tbl)
        .bind(col)
        .fetch_one(&app.db)
        .await
        .expect("comment lookup");
        assert!(
            comment.as_deref().is_some_and(|c| c.starts_with("phi:")),
            "{tbl}.{col} must carry a phi: schema marker, got {comment:?}"
        );
    }
}
