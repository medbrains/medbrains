//! `GET /api/opd/queue?earlier_open=true` on a migrated database: still-open
//! visits from before the day, oldest first, in the department asked for;
//! never a finished visit, the day's own queue or another hospital's visit.
//!
//! ```text
//! DATABASE_URL=… cargo test -p medbrains-opd --test earlier_open_visits -- --ignored
//! ```

#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)]

use chrono::NaiveDate;
use medbrains_opd::{ListQueueQuery, queue_rows};
use medbrains_server_core::middleware::auth::Claims;
use sqlx::PgPool;
use uuid::Uuid;

/// (tenant, patient, medicine department, surgery department).
type Hospital = (Uuid, Uuid, Uuid, Uuid);

/// A hospital with a patient and two departments, GM and GS.
async fn hospital(db: &PgPool) -> Hospital {
    sqlx::query_as(
        "WITH t AS (INSERT INTO tenants (code, name, hospital_type) \
                    VALUES ($1, 'Earlier open test', 'multi_specialty') RETURNING id), \
         p AS (INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
               SELECT id, $1, 'Test', 'Patient', 'female', '9000000000' FROM t RETURNING id), \
         d AS (INSERT INTO departments (tenant_id, code, name, department_type) \
               SELECT t.id, c, c, 'clinical' FROM t, unnest(ARRAY['GM', 'GS']) c \
               RETURNING id, code) \
         SELECT t.id, p.id, (SELECT id FROM d WHERE code = 'GM'), \
                (SELECT id FROM d WHERE code = 'GS') FROM t, p",
    )
    .bind(format!("EO{}", &Uuid::new_v4().simple().to_string()[..10]).to_uppercase())
    .fetch_one(db)
    .await
    .unwrap()
}

/// A visit whose queue row is dated `days_before` 10 Jan 2026, at `status`.
async fn visit(db: &PgPool, h: Hospital, dept: Uuid, days_before: i32, status: &str) -> Uuid {
    sqlx::query_scalar(
        "WITH e AS (INSERT INTO encounters (tenant_id, patient_id, encounter_type, status, \
                                            department_id) \
                    VALUES ($1, $2, 'opd', 'in_progress', $3) RETURNING id) \
         INSERT INTO opd_queues (tenant_id, encounter_id, department_id, token_number, status, \
                                 queue_date) \
         SELECT $1, e.id, $3, 1, $4::queue_status, DATE '2026-01-10' - $5 FROM e RETURNING id",
    )
    .bind(h.0)
    .bind(h.1)
    .bind(dept)
    .bind(status)
    .bind(days_before)
    .fetch_one(db)
    .await
    .unwrap()
}

/// The queue for 10 Jan 2026 as a doctor of `tenant` reads it.
async fn read(db: &PgPool, tenant: Uuid, earlier_open: bool, dept: Option<Uuid>) -> Vec<Uuid> {
    let claims: Claims = serde_json::from_value(serde_json::json!({
        "sub": Uuid::new_v4(), "tenant_id": tenant, "role": "doctor",
        "permissions": ["patients.view"], "exp": 0,
    }))
    .unwrap();
    let params = ListQueueQuery {
        date: NaiveDate::from_ymd_opt(2026, 1, 10),
        department_id: dept,
        earlier_open: Some(earlier_open),
        ..Default::default()
    };
    let mut conn = db.acquire().await.unwrap();
    let rows = queue_rows(&mut conn, &claims, &params).await.unwrap();
    rows.into_iter().map(|r| r.id).collect()
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn earlier_open_lists_unfinished_visits_oldest_first() {
    let db = PgPool::connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL"))
        .await
        .unwrap();
    let h = hospital(&db).await;
    let (tenant, _, medicine, surgery) = h;
    let oldest = visit(&db, h, medicine, 3, "in_consultation").await;
    let other_dept = visit(&db, h, surgery, 2, "called").await;
    let waiting = visit(&db, h, medicine, 1, "waiting").await;
    visit(&db, h, medicine, 1, "completed").await;
    visit(&db, h, medicine, 2, "no_show").await;
    let today = visit(&db, h, medicine, 0, "waiting").await;
    let other = hospital(&db).await;
    visit(&db, other, other.2, 1, "waiting").await;

    assert_eq!(
        read(&db, tenant, true, None).await,
        vec![oldest, other_dept, waiting]
    );
    assert_eq!(
        read(&db, tenant, true, Some(medicine)).await,
        vec![oldest, waiting]
    );
    assert_eq!(read(&db, tenant, false, None).await, vec![today]);
}
