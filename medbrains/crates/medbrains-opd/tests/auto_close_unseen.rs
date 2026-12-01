//! Closing OPD visits nobody called, against a real, migrated database: a
//! visit registered on a clinic day that has ended (the hospital's own clock,
//! not UTC) and never called closes as `cancelled`, reason `unseen_day_end`,
//! no fee, its queue row `expired`, audited as the system. Today's visits,
//! visits a doctor called or started or wrote a diagnosis on, and a hospital
//! with auto-close off are left alone; a second pass closes nothing.
//!
//! ```text
//! DATABASE_URL=… cargo test -p medbrains-opd --test auto_close_unseen -- --ignored
//! ```

#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)]

use chrono::NaiveDate;
use medbrains_opd::unseen_close::close_unseen_for_tenant;
use sqlx::PgPool;
use uuid::Uuid;

struct Hospital {
    tenant: Uuid,
    patient: Uuid,
    department: Uuid,
    today: NaiveDate,
}

async fn pool() -> PgPool {
    PgPool::connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL"))
        .await
        .expect("connect")
}

/// A timezone whose date differs from UTC's right now, so a check made on
/// the UTC date instead of the hospital's gets at least one row wrong.
async fn zone_off_utc(db: &PgPool) -> &'static str {
    let utc_hour: f64 =
        sqlx::query_scalar("SELECT EXTRACT(HOUR FROM now() AT TIME ZONE 'UTC')::float8")
            .fetch_one(db)
            .await
            .unwrap();
    if utc_hour >= 10.0 {
        "Pacific/Kiritimati"
    } else {
        "Pacific/Pago_Pago"
    }
}

/// A hospital on `zone`; `minutes` is its auto-close setting, `None` for never set.
async fn hospital(db: &PgPool, zone: &str, minutes: Option<i32>) -> Hospital {
    let code = Uuid::new_v4().simple().to_string()[..10].to_uppercase();
    let tenant: Uuid = sqlx::query_scalar(
        "INSERT INTO tenants (code, name, hospital_type, timezone) \
         VALUES ($1, 'Unseen-close test', 'multi_specialty', $2) RETURNING id",
    )
    .bind(format!("UC{code}"))
    .bind(zone)
    .fetch_one(db)
    .await
    .unwrap();
    let patient: Uuid = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
         VALUES ($1, $2, 'Test', 'Patient', 'female', '9000000000') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("UC-{code}"))
    .fetch_one(db)
    .await
    .unwrap();
    let department: Uuid = sqlx::query_scalar(
        "INSERT INTO departments (tenant_id, code, name, department_type) \
         VALUES ($1, 'GM', 'General Medicine', 'clinical') RETURNING id",
    )
    .bind(tenant)
    .fetch_one(db)
    .await
    .unwrap();
    if let Some(minutes) = minutes {
        sqlx::query(
            "INSERT INTO tenant_settings (tenant_id, category, key, value) \
             VALUES ($1, 'opd', 'auto_close_after_minutes', $2)",
        )
        .bind(tenant)
        .bind(serde_json::json!(minutes))
        .execute(db)
        .await
        .unwrap();
    }
    let today: NaiveDate = sqlx::query_scalar("SELECT (now() AT TIME ZONE $1)::date")
        .bind(zone)
        .fetch_one(db)
        .await
        .unwrap();
    Hospital {
        tenant,
        patient,
        department,
        today,
    }
}

/// A visit at `visit_status` whose own queue row is `queue_status` on `day`,
/// called (an hour ago) or not; returns the encounter.
async fn visit(
    db: &PgPool,
    h: &Hospital,
    (visit_status, queue_status): (&str, &str),
    day: NaiveDate,
    called: bool,
) -> Uuid {
    let encounter: Uuid = sqlx::query_scalar(
        "INSERT INTO encounters (tenant_id, patient_id, encounter_type, status, department_id, \
                                 encounter_date) \
         VALUES ($1, $2, 'opd', $3::encounter_status, $4, $5) RETURNING id",
    )
    .bind(h.tenant)
    .bind(h.patient)
    .bind(visit_status)
    .bind(h.department)
    .bind(day)
    .fetch_one(db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO opd_queues (tenant_id, encounter_id, department_id, token_number, status, \
                                 queue_date, called_at) \
         VALUES ($1, $2, $3, 1, $4::queue_status, $5, \
                 CASE WHEN $6 THEN now() - interval '1 hour' END)",
    )
    .bind(h.tenant)
    .bind(encounter)
    .bind(h.department)
    .bind(queue_status)
    .bind(day)
    .bind(called)
    .execute(db)
    .await
    .unwrap();
    encounter
}

/// The visit's status and close reason, its queue row's status, and the
/// invoices plus queued charges it has.
async fn state_of(db: &PgPool, encounter: Uuid) -> (String, Option<String>, String, i64) {
    sqlx::query_as(
        "SELECT e.status::text, e.close_reason, q.status::text, \
                (SELECT count(*) FROM invoices i WHERE i.encounter_id = e.id) \
              + (SELECT count(*) FROM charge_attention_items c WHERE c.encounter_id = e.id) \
           FROM encounters e JOIN opd_queues q ON q.encounter_id = e.id WHERE e.id = $1",
    )
    .bind(encounter)
    .fetch_one(db)
    .await
    .unwrap()
}

fn still(visit: &str, queue: &str) -> (String, Option<String>, String, i64) {
    (visit.to_owned(), None, queue.to_owned(), 0)
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn a_visit_nobody_called_closes_as_not_seen_once_its_day_ends() {
    let db = pool().await;
    let zone = zone_off_utc(&db).await;
    let h = hospital(&db, zone, Some(60)).await;
    let yesterday = h.today.pred_opt().unwrap();
    let waiting = visit(&db, &h, ("open", "waiting"), yesterday, false).await;
    let rolled = visit(&db, &h, ("open", "expired"), yesterday, false).await;
    let today = visit(&db, &h, ("open", "waiting"), h.today, false).await;
    let started = visit(&db, &h, ("in_progress", "in_consultation"), yesterday, true).await;
    let called = visit(&db, &h, ("open", "expired"), yesterday, true).await;
    let diagnosed = visit(&db, &h, ("open", "expired"), yesterday, false).await;
    sqlx::query(
        "INSERT INTO diagnoses (tenant_id, encounter_id, description) \
         VALUES ($1, $2, 'Recorded without pressing Call')",
    )
    .bind(h.tenant)
    .bind(diagnosed)
    .execute(&db)
    .await
    .unwrap();
    let off = hospital(&db, zone, None).await;
    let off_waiting = visit(
        &db,
        &off,
        ("open", "waiting"),
        off.today.pred_opt().unwrap(),
        false,
    )
    .await;

    let mut closed = close_unseen_for_tenant(&db, h.tenant).await.unwrap();
    closed.sort();
    let mut want = vec![waiting, rolled];
    want.sort();
    assert_eq!(
        closed, want,
        "only yesterday's never-called visits ({zone})"
    );

    let not_seen = (
        "cancelled".to_owned(),
        Some("unseen_day_end".to_owned()),
        "expired".to_owned(),
        0,
    );
    assert_eq!(state_of(&db, waiting).await, not_seen, "closed, no fee");
    assert_eq!(state_of(&db, rolled).await, not_seen);
    assert_eq!(
        state_of(&db, today).await,
        still("open", "waiting"),
        "today is still running"
    );
    assert_eq!(
        state_of(&db, started).await,
        still("in_progress", "in_consultation")
    );
    assert_eq!(
        state_of(&db, called).await,
        still("open", "expired"),
        "a called patient was seen"
    );
    assert_eq!(
        state_of(&db, diagnosed).await,
        still("open", "expired"),
        "a visit with a diagnosis on it was seen, called or not"
    );

    let audit: (Option<Uuid>, serde_json::Value) = sqlx::query_as(
        "SELECT user_id, new_values FROM audit_log \
         WHERE tenant_id = $1 AND action = 'opd.visit.closed_unseen' AND entity_id = $2",
    )
    .bind(h.tenant)
    .bind(waiting)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(audit.0, None, "the system, not a person");
    assert_eq!(audit.1["close_reason"], "unseen_day_end");

    assert!(
        close_unseen_for_tenant(&db, h.tenant)
            .await
            .unwrap()
            .is_empty(),
        "nothing twice"
    );
    assert!(
        close_unseen_for_tenant(&db, off.tenant)
            .await
            .unwrap()
            .is_empty(),
        "setting off"
    );
    assert_eq!(state_of(&db, off_waiting).await, still("open", "waiting"));
}
