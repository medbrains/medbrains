//! `GET /api/opd/queue?doctor_id=…&include_unassigned=true` on a migrated
//! database: a doctor's own visits and the visits assigned to nobody, today's
//! and the earlier days' still open; never a colleague's visit or another
//! hospital's, and without the flag the doctor filter matches exactly.
//!
//! ```text
//! DATABASE_URL=… cargo test -p medbrains-opd --test my_patients_unassigned -- --ignored
//! ```

#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)]

use chrono::NaiveDate;
use medbrains_opd::{ListQueueQuery, queue_rows};
use medbrains_server_core::middleware::auth::Claims;
use sqlx::PgPool;
use uuid::Uuid;

/// (tenant, patient, department, doctor A, doctor B).
type Hospital = (Uuid, Uuid, Uuid, Uuid, Uuid);

/// A hospital with a patient, one department and two doctors.
async fn hospital(db: &PgPool) -> Hospital {
    sqlx::query_as(
        "WITH t AS (INSERT INTO tenants (code, name, hospital_type) \
                    VALUES ($1, 'My patients test', 'multi_specialty') RETURNING id), \
         p AS (INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
               SELECT id, $1, 'Test', 'Patient', 'female', '9000000000' FROM t RETURNING id), \
         d AS (INSERT INTO departments (tenant_id, code, name, department_type) \
               SELECT id, 'GM', 'GM', 'clinical' FROM t RETURNING id), \
         u AS (INSERT INTO users (tenant_id, username, email, full_name, role) \
               SELECT t.id, lower($1) || n, lower($1) || n || '@opd.test', 'Doctor ' || n, 'doctor' \
                 FROM t, unnest(ARRAY['a', 'b']) n RETURNING id, full_name) \
         SELECT t.id, p.id, d.id, (SELECT id FROM u WHERE full_name = 'Doctor a'), \
                (SELECT id FROM u WHERE full_name = 'Doctor b') FROM t, p, d",
    )
    .bind(format!("MP{}", &Uuid::new_v4().simple().to_string()[..10]).to_uppercase())
    .fetch_one(db)
    .await
    .unwrap()
}

/// A waiting visit for `doctor` (None: unassigned) dated `days_before` 10 Jan 2026.
async fn visit(db: &PgPool, h: Hospital, doctor: Option<Uuid>, days_before: i32) -> Uuid {
    sqlx::query_scalar(
        "WITH e AS (INSERT INTO encounters (tenant_id, patient_id, encounter_type, status, \
                                            department_id, doctor_id) \
                    VALUES ($1, $2, 'opd', 'in_progress', $3, $4) RETURNING id) \
         INSERT INTO opd_queues (tenant_id, encounter_id, department_id, doctor_id, \
                                 token_number, status, queue_date) \
         SELECT $1, e.id, $3, $4, (SELECT count(*) + 1 FROM opd_queues WHERE tenant_id = $1), \
                'waiting', DATE '2026-01-10' - $5 FROM e RETURNING id",
    )
    .bind(h.0)
    .bind(h.1)
    .bind(h.2)
    .bind(doctor)
    .bind(days_before)
    .fetch_one(db)
    .await
    .unwrap()
}

/// The queue for 10 Jan 2026 as doctor A of `h` reads it with `params`.
async fn read(db: &PgPool, h: Hospital, params: ListQueueQuery) -> Vec<Uuid> {
    let claims: Claims = serde_json::from_value(serde_json::json!({
        "sub": h.3, "tenant_id": h.0, "role": "doctor",
        "permissions": ["patients.view"], "exp": 0,
    }))
    .unwrap();
    let params = ListQueueQuery {
        date: NaiveDate::from_ymd_opt(2026, 1, 10),
        ..params
    };
    let mut conn = db.acquire().await.unwrap();
    let rows = queue_rows(&mut conn, &claims, &params).await.unwrap();
    rows.into_iter().map(|r| r.id).collect()
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn my_patients_include_the_unassigned_only_when_asked() {
    let db = PgPool::connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL"))
        .await
        .unwrap();
    let h = hospital(&db).await;
    let mine = visit(&db, h, Some(h.3), 0).await;
    let colleague = visit(&db, h, Some(h.4), 0).await;
    let unassigned = visit(&db, h, None, 0).await;
    let earlier_unassigned = visit(&db, h, None, 1).await;
    let other = hospital(&db).await;
    visit(&db, other, None, 0).await;

    let exact = ListQueueQuery {
        doctor_id: Some(h.3),
        ..Default::default()
    };
    assert_eq!(read(&db, h, exact).await, vec![mine]);
    let with_unassigned = || ListQueueQuery {
        doctor_id: Some(h.3),
        include_unassigned: Some(true),
        ..Default::default()
    };
    assert_eq!(
        read(&db, h, with_unassigned()).await,
        vec![mine, unassigned]
    );
    let mine_flag = ListQueueQuery {
        mine: Some(true),
        include_unassigned: Some(true),
        ..Default::default()
    };
    assert_eq!(read(&db, h, mine_flag).await, vec![mine, unassigned]);
    let earlier = ListQueueQuery {
        earlier_open: Some(true),
        ..with_unassigned()
    };
    assert_eq!(read(&db, h, earlier).await, vec![earlier_unassigned]);
    // Without a doctor the flag narrows nothing.
    let everyone = ListQueueQuery {
        include_unassigned: Some(true),
        ..Default::default()
    };
    assert_eq!(
        read(&db, h, everyone).await,
        vec![mine, colleague, unassigned]
    );
}
