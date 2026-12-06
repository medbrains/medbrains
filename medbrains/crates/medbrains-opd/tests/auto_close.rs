//! OPD auto-close against a real, migrated database: a visit the doctor
//! started more than the hospital's minutes ago closes like the doctor's own
//! "complete" (queue row, visit, token), marked as closed automatically and
//! audited as the system; a visit still waiting that long after check-in
//! closes the same way, audited as never called; anything newer, a hospital
//! with the setting off and another hospital's visits are left alone; notes
//! stay drafts; a second pass closes nothing. A visit the queue dropped
//! (its row expired on an earlier day, or deleted) closes once past the window
//! from check-in, its queue row left as it was, audited with why.
//!
//! ```text
//! DATABASE_URL=… cargo test -p medbrains-opd --test auto_close -- --ignored
//! ```

#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)]

use medbrains_core::encounter::QueueStatus;
use medbrains_opd::auto_close::{CloseKind, close_due_for_tenant};
use sqlx::PgPool;
use uuid::Uuid;

struct Hospital {
    tenant: Uuid,
    doctor: Uuid,
    patient: Uuid,
    department: Uuid,
}

struct Visit {
    queue: Uuid,
    encounter: Uuid,
    note: Uuid,
}

async fn pool() -> PgPool {
    PgPool::connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL"))
        .await
        .expect("connect")
}

/// A hospital with a doctor, a patient and a department; `minutes` is its
/// auto-close setting, `None` for never set.
async fn hospital(db: &PgPool, minutes: Option<i32>) -> Hospital {
    let code = Uuid::new_v4().simple().to_string()[..10].to_uppercase();
    let tenant: Uuid = sqlx::query_scalar(
        "INSERT INTO tenants (code, name, hospital_type) \
         VALUES ($1, 'Auto-close test', 'multi_specialty') RETURNING id",
    )
    .bind(format!("AC{code}"))
    .fetch_one(db)
    .await
    .unwrap();
    let doctor: Uuid = sqlx::query_scalar(
        "INSERT INTO users (tenant_id, username, email, full_name, role) \
         VALUES ($1, $2, $3, 'Dr Test', 'doctor') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("ac{}", code.to_lowercase()))
    .bind(format!("ac{}@autoclose.test", code.to_lowercase()))
    .fetch_one(db)
    .await
    .unwrap();
    let patient: Uuid = sqlx::query_scalar(
        "INSERT INTO patients (tenant_id, uhid, first_name, last_name, gender, phone) \
         VALUES ($1, $2, 'Test', 'Patient', 'female', '9000000000') RETURNING id",
    )
    .bind(tenant)
    .bind(format!("AC-{code}"))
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
    Hospital {
        tenant,
        doctor,
        patient,
        department,
    }
}

/// A visit with its queue row at `status`, a token on the board and a draft
/// note. `mins_ago` is when the patient was called in, or for a waiting row
/// (never called, last moved two hours ago) when they checked in.
async fn visit(db: &PgPool, h: &Hospital, status: &str, mins_ago: i32) -> Visit {
    let encounter: Uuid = sqlx::query_scalar(
        "INSERT INTO encounters (tenant_id, patient_id, encounter_type, status, department_id, \
                                 doctor_id) \
         VALUES ($1, $2, 'opd', 'in_progress', $3, $4) RETURNING id",
    )
    .bind(h.tenant)
    .bind(h.patient)
    .bind(h.department)
    .bind(h.doctor)
    .fetch_one(db)
    .await
    .unwrap();
    let queue: Uuid = sqlx::query_scalar(
        "INSERT INTO opd_queues (tenant_id, encounter_id, department_id, doctor_id, \
                                 token_number, status, called_at, updated_at, created_at) \
         VALUES ($1, $2, $3, $4, 1, $5::queue_status, \
                 CASE WHEN $5 = 'waiting' THEN NULL \
                      ELSE now() - make_interval(mins => $6) END, \
                 now() - interval '2 hours', now() - make_interval(mins => $6)) \
         RETURNING id",
    )
    .bind(h.tenant)
    .bind(encounter)
    .bind(h.department)
    .bind(h.doctor)
    .bind(status)
    .bind(mins_ago)
    .fetch_one(db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO tokens (tenant_id, module, number, seq, status, entity_type, entity_id) \
         VALUES ($1, 'opd', 'T-001', 1, 'serving', 'encounter', $2)",
    )
    .bind(h.tenant)
    .bind(encounter)
    .execute(db)
    .await
    .unwrap();
    let note: Uuid = sqlx::query_scalar(
        "INSERT INTO clinical_notes (tenant_id, patient_id, encounter_id, note_type_id, \
                                     author_id, author_role) \
         SELECT $1, $2, $3, id, $4, 'doctor' FROM note_types WHERE tenant_id = $1 LIMIT 1 \
         RETURNING id",
    )
    .bind(h.tenant)
    .bind(h.patient)
    .bind(encounter)
    .bind(h.doctor)
    .fetch_one(db)
    .await
    .unwrap();
    Visit {
        queue,
        encounter,
        note,
    }
}

/// The queue row's status, the visit's status and close reason, the token's
/// status, and the note's status and signature time.
async fn state_of(
    db: &PgPool,
    v: &Visit,
) -> (String, String, Option<String>, String, String, bool) {
    sqlx::query_as(
        "SELECT q.status::text, e.status::text, e.close_reason, t.status, n.status, \
                n.signed_at IS NOT NULL \
           FROM opd_queues q JOIN encounters e ON e.id = q.encounter_id \
           JOIN tokens t ON t.entity_id = e.id AND t.entity_type = 'encounter' \
           JOIN clinical_notes n ON n.id = $2 \
          WHERE q.id = $1",
    )
    .bind(v.queue)
    .bind(v.note)
    .fetch_one(db)
    .await
    .unwrap()
}

/// The visit's auto-close audit row: who closed it and what was recorded.
async fn audit_of(db: &PgPool, tenant: Uuid, encounter: Uuid) -> (Option<Uuid>, serde_json::Value) {
    sqlx::query_as(
        "SELECT user_id, new_values FROM audit_log \
         WHERE tenant_id = $1 AND action = 'opd.visit.auto_closed' AND entity_id = $2",
    )
    .bind(tenant)
    .bind(encounter)
    .fetch_one(db)
    .await
    .unwrap()
}

/// The visit as the pass leaves it: completed, closed automatically, token off
/// the board, note still a draft.
fn done() -> (String, String, Option<String>, String, String, bool) {
    (
        "completed".to_owned(),
        "completed".to_owned(),
        Some("auto_inactivity".to_owned()),
        "completed".to_owned(),
        "draft".to_owned(),
        false,
    )
}

fn open(status: &str) -> (String, String, Option<String>, String, String, bool) {
    (
        status.to_owned(),
        "in_progress".to_owned(),
        None,
        "serving".to_owned(),
        "draft".to_owned(),
        false,
    )
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn a_started_visit_past_the_window_closes_like_the_doctor_closed_it() {
    let db = pool().await;
    let h = hospital(&db, Some(60)).await;
    let due = visit(&db, &h, "in_consultation", 61).await;
    let called_due = visit(&db, &h, "called", 61).await;
    let recent = visit(&db, &h, "in_consultation", 59).await;
    let other = hospital(&db, Some(60)).await;
    let other_due = visit(&db, &other, "in_consultation", 120).await;
    let off = hospital(&db, None).await;
    let off_due = visit(&db, &off, "in_consultation", 120).await;
    let zero = hospital(&db, Some(0)).await;
    let zero_due = visit(&db, &zero, "in_consultation", 120).await;

    let closed = close_due_for_tenant(&db, h.tenant).await.unwrap();
    let mut ids: Vec<Uuid> = closed.iter().map(|c| c.queue.id).collect();
    ids.sort();
    let mut want = vec![due.queue, called_due.queue];
    want.sort();
    assert_eq!(
        ids, want,
        "only the two started visits past 60 minutes close"
    );
    assert!(closed.iter().all(|c| c.kind == CloseKind::Started));
    assert!(
        closed.iter().all(|c| c.actor == h.doctor),
        "made in the doctor's name"
    );

    assert_eq!(
        state_of(&db, &due).await,
        done(),
        "closed, token off the board, note a draft"
    );
    assert_eq!(state_of(&db, &called_due).await, done());
    assert_eq!(state_of(&db, &recent).await, open("in_consultation"));
    assert_eq!(
        state_of(&db, &other_due).await,
        open("in_consultation"),
        "other hospital"
    );

    let audit = audit_of(&db, h.tenant, due.encounter).await;
    assert_eq!(audit.0, None, "the system, not a person");
    assert_eq!(audit.1["auto_close_after_minutes"], 60);
    assert_eq!(audit.1["queue_id"], due.queue.to_string());
    assert_eq!(audit.1["never_called"], false);

    assert!(
        close_due_for_tenant(&db, h.tenant)
            .await
            .unwrap()
            .is_empty(),
        "nothing twice"
    );
    let audits: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'opd.visit.auto_closed'",
    )
    .bind(h.tenant)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(audits, 2);

    for (tenant, v) in [(off.tenant, &off_due), (zero.tenant, &zero_due)] {
        assert!(
            close_due_for_tenant(&db, tenant).await.unwrap().is_empty(),
            "setting off"
        );
        assert_eq!(state_of(&db, v).await, open("in_consultation"));
    }
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn a_visit_nobody_called_closes_from_check_in_audited_as_never_called() {
    let db = pool().await;
    let h = hospital(&db, Some(60)).await;
    let due = visit(&db, &h, "waiting", 61).await;
    let recent = visit(&db, &h, "waiting", 59).await;
    let off = hospital(&db, None).await;
    let off_due = visit(&db, &off, "waiting", 120).await;

    let closed = close_due_for_tenant(&db, h.tenant).await.unwrap();
    let ids: Vec<(Uuid, CloseKind)> = closed.iter().map(|c| (c.queue.id, c.kind)).collect();
    assert_eq!(
        ids,
        vec![(due.queue, CloseKind::NeverCalled)],
        "only the one checked in 61 minutes ago"
    );
    assert_eq!(closed[0].queue.status, QueueStatus::Completed);
    assert_eq!(closed[0].actor, h.doctor, "made in the doctor's name");
    assert_eq!(state_of(&db, &due).await, done(), "closed as if seen");
    assert_eq!(state_of(&db, &recent).await, open("waiting"));

    let audit = audit_of(&db, h.tenant, due.encounter).await;
    assert_eq!(audit.0, None, "the system, not a person");
    assert_eq!(audit.1["never_called"], true);

    assert!(
        close_due_for_tenant(&db, h.tenant)
            .await
            .unwrap()
            .is_empty(),
        "nothing twice"
    );
    assert!(
        close_due_for_tenant(&db, off.tenant)
            .await
            .unwrap()
            .is_empty(),
        "setting off"
    );
    assert_eq!(state_of(&db, &off_due).await, open("waiting"));
}

/// Drop a visit from the queue as the live hospital's were: checked in a day
/// ago, its row expired by yesterday's rollover or, with `deleted`, removed.
async fn dropped(db: &PgPool, h: &Hospital, deleted: bool) -> Visit {
    let v = visit(db, h, "waiting", 24 * 60).await;
    sqlx::query(
        "UPDATE opd_queues SET queue_date = CURRENT_DATE - 1, \
                status = CASE WHEN $2 THEN status ELSE 'expired'::queue_status END, \
                deleted_at = CASE WHEN $2 THEN now() END \
          WHERE id = $1",
    )
    .bind(v.queue)
    .bind(deleted)
    .execute(db)
    .await
    .unwrap();
    sqlx::query("UPDATE encounters SET created_at = now() - interval '1 day' WHERE id = $1")
        .bind(v.encounter)
        .execute(db)
        .await
        .unwrap();
    v
}

/// The queue row's status, and the visit's status and close reason.
async fn visit_state(db: &PgPool, v: &Visit) -> (String, String, Option<String>) {
    let s = state_of(db, v).await;
    (s.0, s.1, s.2)
}

#[tokio::test]
#[ignore = "needs DATABASE_URL"]
async fn a_visit_the_queue_dropped_closes_once_audited_with_why() {
    let db = pool().await;
    let h = hospital(&db, Some(60)).await;
    let expired = dropped(&db, &h, false).await;
    let deleted = dropped(&db, &h, true).await;
    let recent = visit(&db, &h, "waiting", 30).await;
    // Yesterday's row expired, but the visit is back in today's queue.
    let requeued = dropped(&db, &h, false).await;
    sqlx::query(
        "INSERT INTO opd_queues (tenant_id, encounter_id, department_id, doctor_id, \
                                 token_number, status) \
         SELECT tenant_id, encounter_id, department_id, doctor_id, 2, 'waiting' \
           FROM opd_queues WHERE id = $1",
    )
    .bind(requeued.queue)
    .execute(&db)
    .await
    .unwrap();
    let off = hospital(&db, None).await;
    let off_expired = dropped(&db, &off, false).await;

    let closed = close_due_for_tenant(&db, h.tenant).await.unwrap();
    let mut got: Vec<(Uuid, CloseKind)> = closed.iter().map(|c| (c.queue.id, c.kind)).collect();
    got.sort_by_key(|g| g.0);
    let mut want = vec![
        (expired.queue, CloseKind::QueueExpired),
        (deleted.queue, CloseKind::QueueDeleted),
    ];
    want.sort_by_key(|w| w.0);
    assert_eq!(got, want, "only the two visits the queue dropped");
    let closed_as = |queue: &str| {
        (
            queue.to_owned(),
            "completed".to_owned(),
            Some("auto_inactivity".to_owned()),
        )
    };
    assert_eq!(
        visit_state(&db, &expired).await,
        closed_as("expired"),
        "queue row left as it was"
    );
    assert_eq!(visit_state(&db, &deleted).await, closed_as("waiting"));
    assert_eq!(
        state_of(&db, &recent).await,
        open("waiting"),
        "inside the window"
    );
    assert_eq!(
        visit_state(&db, &requeued).await.1,
        "in_progress",
        "today's live row is the window's to decide"
    );
    for (v, reason) in [(&expired, "queue_expired"), (&deleted, "queue_deleted")] {
        let audit = audit_of(&db, h.tenant, v.encounter).await;
        assert_eq!(audit.0, None, "the system, not a person");
        assert_eq!(audit.1["reason"], reason);
        assert_eq!(audit.1["never_called"], false);
    }

    assert!(
        close_due_for_tenant(&db, h.tenant)
            .await
            .unwrap()
            .is_empty(),
        "nothing twice"
    );
    assert!(
        close_due_for_tenant(&db, off.tenant)
            .await
            .unwrap()
            .is_empty(),
        "setting off"
    );
    assert_eq!(visit_state(&db, &off_expired).await.1, "in_progress");
}
