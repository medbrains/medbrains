#![cfg(test)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

//! Integration and security tests for `EncryptedVault` local-first CRUD operations.

use std::fs;
use std::path::Path;

use rusqlite::Connection;
use serde_json::json;
use tempfile::tempdir;
use uuid::Uuid;

use crate::{
    EncryptedVault, OfflineIdBlock, OutboxEntry, PatientRecord, SALT_LEN, VaultError, VaultKeys,
};

/// Derives deterministic test keys from a synthetic device secret and staff PIN.
fn test_keys(pin: &str) -> VaultKeys {
    VaultKeys::derive(&[0x42; 32], pin, &[0x19; SALT_LEN]).expect("derive keys")
}

/// Builds a synthetic patient record for encrypted CRUD and blind-index tests.
fn pt(tid: Uuid, uhid: &str, phone: &str, name: &str, hour: u8) -> PatientRecord {
    PatientRecord {
        record_id: Uuid::new_v4(),
        tenant_id: tid,
        uhid: uhid.to_owned(),
        phone: phone.to_owned(),
        full_name: name.to_owned(),
        payload: json!({ "allergies": ["Penicillin"], "diagnosis": "Viral Fever" }),
        updated_at: format!("2026-12-14T{hour:02}:00:00Z"),
    }
}

/// Builds a synthetic outbox mutation for FIFO and status-transition tests.
fn ob(tid: Uuid, endpoint: &str, min: u8, drug: &str) -> OutboxEntry {
    OutboxEntry {
        id: Uuid::new_v4(),
        tenant_id: tid,
        endpoint: endpoint.to_owned(),
        method: "POST".to_owned(),
        payload: json!({ "drug": drug, "dose": "500mg" }),
        status: "pending".to_owned(),
        attempts: 0,
        last_error: None,
        created_at: format!("2026-12-14T10:{min:02}:00Z"),
    }
}

/// Builds a synthetic offline ID sequence block.
fn id_block(tid: Uuid, kind: &str, prefix: &str, next: i64, max: i64, pad: u8) -> OfflineIdBlock {
    OfflineIdBlock {
        tenant_id: tid,
        kind: kind.to_owned(),
        prefix: prefix.to_owned(),
        next_seq: next,
        max_seq: max,
        pad_width: pad,
    }
}

/// Reads the SQLite database file and any WAL sidecar into a single byte buffer.
fn read_raw_sqlite(db: &Path) -> Vec<u8> {
    let mut bytes = fs::read(db).expect("read db");
    if let Ok(wal) = fs::read(format!("{}-wal", db.display())) {
        bytes.extend_from_slice(&wal);
    }
    bytes
}

/// Asserts none of `needles` appear verbatim anywhere in `haystack`.
fn assert_no_plaintext(haystack: &[u8], needles: &[&[u8]]) {
    for needle in needles {
        assert!(
            !haystack.windows(needle.len()).any(|w| w == *needle),
            "plaintext PHI leaked to SQLite bytes: {:?}",
            String::from_utf8_lossy(needle)
        );
    }
}

/// Verifies patient upsert, blind-index lookup, recency, tenant isolation, and zero plaintext PHI.
#[test]
fn patient_upsert_blind_index_lookup_and_zero_plaintext_phi() {
    let dir = tempdir().expect("tempdir");
    let db = dir.path().join("nested").join("vault.db");
    let (ta, tb) = (Uuid::new_v4(), Uuid::new_v4());

    let vault = EncryptedVault::open_file(&db, test_keys("1234")).expect("open");
    let mut asha = pt(ta, "RH-000123", "(987) 654-3210", "Asha Kumari", 10);
    let ramesh = pt(ta, "RH-000124", "9876500000", "Ramesh Verma", 11);
    let other = pt(tb, "RH-000123", "9876543210", "Other Patient", 12);

    vault.upsert_patient(&asha).expect("upsert asha");
    vault.upsert_patient(&ramesh).expect("upsert ramesh");
    vault.upsert_patient(&other).expect("upsert other");
    asha.updated_at = "2026-12-14T13:00:00Z".to_owned();
    asha.payload = json!({ "allergies": ["Sulfa"], "diagnosis": "Migraine" });
    vault.upsert_patient(&asha).expect("update asha");
    drop(vault);

    let v2 = EncryptedVault::open_file(&db, test_keys("1234")).expect("reopen");
    assert_eq!(
        v2.find_by_uhid(ta, "  rh-000123 ").expect("uhid"),
        vec![asha.clone()]
    );
    assert_eq!(
        v2.find_by_phone(ta, "9876543210").expect("phone"),
        vec![asha.clone()]
    );
    assert_eq!(v2.find_by_uhid(tb, "RH-000123").expect("tb"), vec![other]);
    assert_eq!(
        v2.find_by_phone(tb, "9876500000").expect("empty"),
        Vec::<PatientRecord>::new()
    );
    assert_eq!(
        v2.list_recent_patients(ta, 1).expect("recent 1"),
        vec![asha.clone()]
    );
    assert_eq!(
        v2.list_recent_patients(ta, 10).expect("recent all"),
        vec![asha, ramesh]
    );
    drop(v2);

    let raw = read_raw_sqlite(&db);
    let needles: &[&[u8]] = &[
        b"Asha Kumari",
        b"Ramesh Verma",
        b"Other Patient",
        b"RH-000123",
        b"9876543210",
        b"Penicillin",
        b"Migraine",
    ];
    assert_no_plaintext(&raw, needles);

    let conn = Connection::open(&db).expect("raw sqlite");
    let sql = "SELECT uhid_idx, phone_idx, name_prefix_idx FROM cached_patients LIMIT 1";
    let indexes: [String; 3] = conn
        .query_row(sql, [], |r| Ok([r.get(0)?, r.get(1)?, r.get(2)?]))
        .expect("indexes");
    for digest in indexes {
        assert_eq!(digest.len(), 64);
        assert!(digest.chars().all(|c| c.is_ascii_hexdigit()));
    }
}

/// Verifies swapping ciphertext between patient rows fails AEAD AAD authentication.
#[test]
fn ciphertext_row_swap_is_rejected_by_aead_aad() {
    let dir = tempdir().expect("tempdir");
    let db = dir.path().join("tamper.db");
    let tid = Uuid::new_v4();
    let vault = EncryptedVault::open_file(&db, test_keys("1234")).expect("open");
    let p1 = pt(tid, "RH-1", "9000000001", "Alpha One", 10);
    let p2 = pt(tid, "RH-2", "9000000002", "Beta Two", 11);
    vault.upsert_patient(&p1).expect("p1");
    vault.upsert_patient(&p2).expect("p2");
    drop(vault);

    let raw = Connection::open(&db).expect("raw sqlite");
    let sql = "UPDATE cached_patients SET ciphertext=(SELECT ciphertext FROM cached_patients WHERE record_id=?1) WHERE record_id=?2";
    raw.execute(
        sql,
        rusqlite::params![p1.record_id.to_string(), p2.record_id.to_string()],
    )
    .expect("swap");
    drop(raw);

    let v2 = EncryptedVault::open_file(&db, test_keys("1234")).expect("reopen");
    assert!(matches!(
        v2.find_by_uhid(tid, "RH-2"),
        Err(VaultError::Crypto)
    ));
}

/// Verifies outbox FIFO ordering, retry increment, conflict quarantine, and synced deletion.
#[test]
fn outbox_fifo_ordering_synced_and_conflict_transitions() {
    let dir = tempdir().expect("tempdir");
    let db = dir.path().join("outbox.db");
    let tid = Uuid::new_v4();
    let vault = EncryptedVault::open_file(&db, test_keys("4321")).expect("open");

    let e1 = ob(tid, "/api/patients", 0, "Amoxicillin");
    let e2 = ob(tid, "/api/opd/rx", 0, "Paracetamol");
    let e3 = ob(tid, "/api/billing", 1, "Ibuprofen");
    for e in [&e1, &e2, &e3] {
        vault.enqueue_outbox(e).expect("enqueue");
    }

    let pending = vault.pending_outbox(10).expect("pending");
    let ids: Vec<Uuid> = pending.iter().map(|e| e.id).collect();
    assert_eq!(ids, vec![e1.id, e2.id, e3.id]);
    assert_eq!(pending[0].payload, e1.payload);

    vault
        .mark_outbox_failed(e1.id, &"e".repeat(400), false)
        .expect("retry");
    let after_retry = vault.pending_outbox(10).expect("after retry");
    assert_eq!((after_retry.len(), after_retry[0].attempts), (3, 1));
    assert_eq!(
        after_retry[0].last_error.as_deref().map(str::len),
        Some(256)
    );

    vault
        .mark_outbox_failed(e2.id, "HTTP 409 conflict", true)
        .expect("conflict");
    let p_ids: Vec<Uuid> = vault
        .pending_outbox(10)
        .expect("p2")
        .iter()
        .map(|e| e.id)
        .collect();
    assert_eq!(p_ids, vec![e1.id, e3.id]);

    let conflicts = vault.conflict_outbox(10).expect("conflicts");
    assert_eq!(conflicts.len(), 1);
    assert_eq!(
        (
            conflicts[0].id,
            conflicts[0].status.as_str(),
            conflicts[0].attempts
        ),
        (e2.id, "conflict", 1)
    );
    assert_eq!(
        conflicts[0].last_error.as_deref(),
        Some("HTTP 409 conflict")
    );

    vault.mark_outbox_synced(e1.id).expect("synced");
    let rem: Vec<Uuid> = vault
        .pending_outbox(10)
        .expect("p3")
        .iter()
        .map(|e| e.id)
        .collect();
    assert_eq!(rem, vec![e3.id]);
    drop(vault);

    assert_no_plaintext(
        &read_raw_sqlite(&db),
        &[b"Amoxicillin", b"Paracetamol", b"Ibuprofen"],
    );
}

/// Verifies atomic offline ID allocation, tenant isolation, persistence, and exhaustion refusal.
#[test]
fn offline_id_block_atomic_allocation_and_exhaustion() {
    let dir = tempdir().expect("tempdir");
    let db = dir.path().join("ids.db");
    let (ta, tb) = (Uuid::new_v4(), Uuid::new_v4());
    let vault = EncryptedVault::open_file(&db, test_keys("1111")).expect("open");

    assert!(matches!(
        vault.allocate_next_id(ta, "uhid"),
        Err(VaultError::IdBlockMissing(_))
    ));
    vault
        .save_id_block(&id_block(ta, "uhid", "RH-", 900_001, 900_002, 6))
        .expect("save ta");
    vault
        .save_id_block(&id_block(tb, "uhid", "CL-", 1, 1, 4))
        .expect("save tb");

    assert_eq!(vault.allocate_next_id(ta, "uhid").expect("a1"), "RH-900001");
    assert_eq!(vault.allocate_next_id(tb, "uhid").expect("b1"), "CL-0001");
    assert!(matches!(
        vault.allocate_next_id(tb, "uhid"),
        Err(VaultError::IdBlockExhausted(_))
    ));
    drop(vault);

    let v2 = EncryptedVault::open_file(&db, test_keys("1111")).expect("reopen");
    assert_eq!(v2.allocate_next_id(ta, "uhid").expect("a2"), "RH-900002");
    assert!(matches!(
        v2.allocate_next_id(ta, "uhid"),
        Err(VaultError::IdBlockExhausted(_))
    ));
}

/// Verifies `wipe_all` clears every local table and `open_in_memory` works ephemerally.
#[test]
fn wipe_all_clears_all_tables_and_in_memory_vault_works() {
    let dir = tempdir().expect("tempdir");
    let db = dir.path().join("wipe.db");
    let tid = Uuid::new_v4();
    let vault = EncryptedVault::open_file(&db, test_keys("5555")).expect("open");

    let pat = pt(tid, "RH-500", "9123456789", "Meera Nair", 10);
    let entry = ob(tid, "/api/patients", 0, "Azithromycin");
    vault.upsert_patient(&pat).expect("upsert");
    vault.enqueue_outbox(&entry).expect("enqueue");
    vault
        .save_id_block(&id_block(tid, "opd_token", "OP-", 10, 20, 3))
        .expect("save block");

    vault.wipe_all().expect("wipe");
    assert_eq!(
        vault.list_recent_patients(tid, 10).expect("pts"),
        Vec::<PatientRecord>::new()
    );
    assert_eq!(
        vault.pending_outbox(10).expect("out"),
        Vec::<OutboxEntry>::new()
    );
    assert!(matches!(
        vault.allocate_next_id(tid, "opd_token"),
        Err(VaultError::IdBlockMissing(_))
    ));
    drop(vault);

    let raw = Connection::open(&db).expect("raw sqlite");
    for t in [
        "cached_patients",
        "sync_outbox",
        "offline_id_blocks",
        "offline_audit",
        "vault_meta",
    ] {
        let c: i64 = raw
            .query_row(&format!("SELECT COUNT(*) FROM {t}"), [], |r| r.get(0))
            .expect("cnt");
        assert_eq!(c, 0, "{t} must be empty");
    }

    let mem = EncryptedVault::open_in_memory(test_keys("2222")).expect("open in-memory");
    assert_eq!(
        mem.pending_outbox(5).expect("empty"),
        Vec::<OutboxEntry>::new()
    );
}
