//! Regression tests for #5263 (signing guard follow-ups from #5259).

use crate::signable_types_test::{
    admin_signer, attend, audits, certificate, is_signed, keyed_staff, patient_visit,
    review_and_sign,
};
use crate::{common, signatures_test};

use reqwest::StatusCode;
use uuid::Uuid;

/// Create a draft IPD discharge summary prepared by `preparer`.
async fn draft_discharge(
    app: &common::TestApp,
    tenant: Uuid,
    (patient, encounter): (Uuid, Uuid),
    preparer: Uuid,
) -> Uuid {
    let adm: Uuid = sqlx::query_scalar(
        "INSERT INTO admissions (tenant_id, encounter_id, patient_id, admitting_doctor) \
         VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(tenant)
    .bind(encounter)
    .bind(patient)
    .bind(preparer)
    .fetch_one(&app.db)
    .await
    .expect("admission");
    sqlx::query_scalar(
        "INSERT INTO ipd_discharge_summaries (tenant_id, admission_id, prepared_by, \
            final_diagnosis, condition_at_discharge, course_in_hospital, follow_up_instructions) \
         VALUES ($1, $2, $3, 'Viral fever', 'Stable', 'Conservative', 'Review in 7 days') \
         RETURNING id",
    )
    .bind(tenant)
    .bind(adm)
    .bind(preparer)
    .fetch_one(&app.db)
    .await
    .expect("discharge summary")
}

/// Finalising own discharge summary (`verified_by = prepared_by`) keeps the
/// drafter's signature; a different verifier clears it.
#[tokio::test]
async fn finalising_own_discharge_summary_keeps_signature_while_other_verifier_clears_it() {
    let app = common::spawn_app_as_request_role().await;
    let (csrf, admin, tenant) = admin_signer(&app).await;
    let (patient, encounter, _) = patient_visit(&app, tenant, admin).await;
    let own = draft_discharge(&app, tenant, (patient, encounter), admin).await;
    let (st, body) = review_and_sign(&app.client, &app, &csrf, "discharge_summary", own).await;
    assert_eq!(st, StatusCode::OK, "sign own: {body}");

    sqlx::query(
        "UPDATE ipd_discharge_summaries SET status = 'finalized'::discharge_summary_status, \
            verified_by = $2, finalized_by = $2, finalized_at = now() WHERE id = $1",
    )
    .bind(own)
    .bind(admin)
    .execute(&app.db)
    .await
    .expect("finalise own");
    assert!(is_signed(&app, "ipd_discharge_summaries", own).await);
    assert_eq!(
        audits(&app, "ipd.discharge_summary.signature_cleared", own).await,
        0
    );

    let other = keyed_staff(&app, &csrf, "doctor").await;
    signatures_test::register_doctor(&app, &other.user_id.to_string()).await;
    let handed = draft_discharge(&app, tenant, (patient, encounter), admin).await;
    app.step_up(&app.client, &csrf, "admin123").await;
    let (st, body) = review_and_sign(&app.client, &app, &csrf, "discharge_summary", handed).await;
    assert_eq!(st, StatusCode::OK, "sign handed: {body}");

    sqlx::query(
        "UPDATE ipd_discharge_summaries SET status = 'finalized'::discharge_summary_status, \
            verified_by = $2 WHERE id = $1",
    )
    .bind(handed)
    .bind(other.user_id)
    .execute(&app.db)
    .await
    .expect("other verifies");
    assert!(!is_signed(&app, "ipd_discharge_summaries", handed).await);
    assert_eq!(
        audits(&app, "ipd.discharge_summary.signature_cleared", handed).await,
        1
    );
}

/// Signed patient context edits clear stale signatures; unsigned columns keep them.
#[tokio::test]
async fn signed_context_edit_on_patient_clears_signature_while_unsigned_column_keeps_it() {
    let app = common::spawn_app_as_request_role().await;
    let (csrf, admin, tenant) = admin_signer(&app).await;
    let cert = certificate(&app, tenant, admin).await;
    let patient: Uuid =
        sqlx::query_scalar("SELECT patient_id FROM medical_certificates WHERE id = $1")
            .bind(cert)
            .fetch_one(&app.db)
            .await
            .expect("patient");
    let (st, body) = review_and_sign(&app.client, &app, &csrf, "medical_certificate", cert).await;
    assert_eq!(st, StatusCode::OK, "sign cert: {body}");

    sqlx::query("UPDATE patients SET phone = '9990001111' WHERE id = $1")
        .bind(patient)
        .execute(&app.db)
        .await
        .expect("update phone");
    assert!(is_signed(&app, "medical_certificates", cert).await);

    sqlx::query("UPDATE patients SET first_name = 'Renamed' WHERE id = $1")
        .bind(patient)
        .execute(&app.db)
        .await
        .expect("update name");
    assert!(!is_signed(&app, "medical_certificates", cert).await);
    assert_eq!(
        audits(&app, "medical_certificate.signature_cleared", cert).await,
        1
    );
}

/// Parent-side guard allows edits on orders with no results, but refuses with
/// `MB409` when an existing child result is hidden behind RLS.
#[tokio::test]
async fn parent_side_guard_refuses_when_child_is_hidden_by_rls_but_allows_empty_order() {
    let app = common::spawn_app_as_request_role().await;
    let (_, admin, tenant) = admin_signer(&app).await;
    let (patient, encounter, dept) = patient_visit(&app, tenant, admin).await;
    attend(&app, tenant, patient, admin).await;
    let tag = &Uuid::new_v4().simple().to_string()[..8];
    let test_id: Uuid = sqlx::query_scalar(
        "INSERT INTO lab_test_catalog (tenant_id, code, name) VALUES ($1, $2, 'CBC') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("SIG-{tag}"))
    .fetch_one(&app.db)
    .await
    .expect("lab test");
    let order_id: Uuid = sqlx::query_scalar(
        "INSERT INTO lab_orders (tenant_id, encounter_id, patient_id, test_id, ordered_by, \
            department_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(tenant)
    .bind(encounter)
    .bind(patient)
    .bind(test_id)
    .bind(admin)
    .bind(dept)
    .fetch_one(&app.db)
    .await
    .expect("lab order");

    let mut tx = app.db.begin().await.expect("tx1");
    sqlx::query("SET LOCAL ROLE medbrains_app")
        .execute(&mut *tx)
        .await
        .expect("role");
    sqlx::query("SELECT set_config('app.tenant_id', $1, true)")
        .bind(tenant.to_string())
        .execute(&mut *tx)
        .await
        .expect("tenant ctx");
    sqlx::query("UPDATE lab_orders SET sample_barcode = 'BC-EMPTY' WHERE id = $1")
        .bind(order_id)
        .execute(&mut *tx)
        .await
        .expect("empty order allowed");
    tx.commit().await.expect("commit1");

    let other_tenant: Uuid = sqlx::query_scalar(
        "INSERT INTO tenants (code, name, hospital_type) VALUES ($1, 'RLS Other', 'multi_specialty') RETURNING id",
    )
    .bind(format!("RLS{}", tag.to_uppercase()))
    .fetch_one(&app.db)
    .await
    .expect("other tenant");
    sqlx::query(
        "INSERT INTO lab_results (tenant_id, order_id, parameter_name, value, unit, entered_by) \
         VALUES ($1, $2, 'Hb', '13.2', 'g/dL', $3)",
    )
    .bind(other_tenant)
    .bind(order_id)
    .bind(admin)
    .execute(&app.db)
    .await
    .expect("hidden result");

    let mut tx2 = app.db.begin().await.expect("tx2");
    sqlx::query("SET LOCAL ROLE medbrains_app")
        .execute(&mut *tx2)
        .await
        .expect("role2");
    sqlx::query("SELECT set_config('app.tenant_id', $1, true)")
        .bind(tenant.to_string())
        .execute(&mut *tx2)
        .await
        .expect("tenant ctx2");
    let err = sqlx::query("UPDATE lab_orders SET sample_barcode = 'BC-HIDDEN' WHERE id = $1")
        .bind(order_id)
        .execute(&mut *tx2)
        .await
        .expect_err("hidden child must refuse");
    let code = err
        .as_database_error()
        .and_then(|d| d.code().map(|c| c.into_owned()));
    assert_eq!(code.as_deref(), Some("MB409"));
}
