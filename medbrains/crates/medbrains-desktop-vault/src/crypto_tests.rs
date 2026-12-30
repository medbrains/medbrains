#![cfg(test)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

//! Unit tests for desktop vault cryptography, data types, and SQLite schema initialization.

use std::collections::BTreeSet;
use std::fmt::Debug;

use rusqlite::Connection;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::json;
use tempfile::tempdir;
use uuid::Uuid;

use crate::{
    DevicePairing, OfflineIdBlock, QueuedMutation, SALT_LEN, VaultError, VaultKeys, VaultStatus,
    chain_hash, init_schema,
};

/// Returns a deterministic 32-byte synthetic OS-keystore device secret.
fn sample_secret() -> [u8; 32] {
    [0x42; 32]
}

/// Returns a deterministic 16-byte salt for repeatable key-derivation tests.
fn sample_salt() -> [u8; SALT_LEN] {
    [0x19; SALT_LEN]
}

/// Synthetic patient payload used to exercise AEAD sealing and opening.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct SampleRecord {
    uhid: String,
    name: String,
    allergies: Vec<String>,
}

/// Builds a synthetic patient record for AEAD round-trip tests.
fn sample_record() -> SampleRecord {
    SampleRecord {
        uhid: "RH-000123".to_owned(),
        name: "Asha Kumari".to_owned(),
        allergies: vec!["Penicillin".to_owned()],
    }
}

/// Asserts a digest string is 64 lowercase hexadecimal characters.
fn assert_hex_64(digest: &str) {
    assert_eq!(digest.len(), 64);
    assert!(
        digest
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    );
}

/// Asserts JSON serialization round-trips without loss.
fn assert_json_round_trip<T: Serialize + DeserializeOwned + PartialEq + Debug>(value: &T) {
    let encoded = serde_json::to_vec(value).expect("serialize");
    let decoded: T = serde_json::from_slice(&encoded).expect("deserialize");
    assert_eq!(&decoded, value);
}

/// Queries SQLite object names matching `sql` into a sorted set.
fn sqlite_names(conn: &Connection, sql: &str) -> BTreeSet<String> {
    let mut stmt = conn.prepare(sql).expect("prepare");
    stmt.query_map([], |r| r.get(0))
        .expect("query")
        .map(|row| row.expect("name"))
        .collect()
}

/// Verifies `random_salt` yields distinct CSPRNG outputs and `Debug` redacts key material.
#[test]
fn random_salt_and_redacted_debug() {
    let (salt_a, salt_b) = (VaultKeys::random_salt(), VaultKeys::random_salt());
    assert_eq!(salt_a.len(), SALT_LEN);
    assert_ne!(salt_a, [0u8; SALT_LEN]);
    assert_ne!(salt_b, [0u8; SALT_LEN]);
    assert_ne!(salt_a, salt_b);
    let keys = VaultKeys::derive(&sample_secret(), "1234", &sample_salt()).expect("derive");
    assert_eq!(format!("{keys:?}"), "VaultKeys([REDACTED])");
}

/// Verifies key derivation is deterministic and refuses short device secrets or short salts.
#[test]
fn derive_validates_inputs_and_is_deterministic() {
    let short_secret = VaultKeys::derive(&[0x42; 15], "1234", &sample_salt());
    assert!(matches!(short_secret, Err(VaultError::InvalidCredentials)));

    let short_salt = VaultKeys::derive(&sample_secret(), "1234", &[0x01; 4]);
    assert!(matches!(short_salt, Err(VaultError::Crypto)));

    let keys_a = VaultKeys::derive(&sample_secret(), "1234", &sample_salt()).expect("derive a");
    let keys_b = VaultKeys::derive(&sample_secret(), "1234", &sample_salt()).expect("derive b");
    let ct = keys_a
        .seal_json("patient:pat-1", &sample_record())
        .expect("seal");
    let opened: SampleRecord = keys_b.open_json("patient:pat-1", &ct).expect("open");
    assert_eq!(opened, sample_record());
    assert_eq!(
        keys_a.blind_index("uhid", "RH-000123"),
        keys_b.blind_index("uhid", "RH-000123")
    );
}

/// Verifies wrong PIN, wrong device secret, or different salt cannot open an AEAD canary.
#[test]
fn wrong_pin_secret_or_salt_refused_when_opening_canary() {
    let salt = sample_salt();
    let ctx = "medbrains:desktop-vault:canary:v1";
    let keys = VaultKeys::derive(&sample_secret(), "9999", &salt).expect("derive");
    let canary = keys.seal_json(ctx, &"medbrains-vault-ok").expect("canary");

    for bad in [
        VaultKeys::derive(&sample_secret(), "0000", &salt).expect("bad pin"),
        VaultKeys::derive(&[0x99; 32], "9999", &salt).expect("bad secret"),
        VaultKeys::derive(&sample_secret(), "9999", &[0x2a; SALT_LEN]).expect("bad salt"),
    ] {
        let err = bad
            .open_json::<String>(ctx, &canary)
            .expect_err("must fail");
        assert!(matches!(err, VaultError::Crypto));
    }
}

/// Verifies AEAD AAD binding rejects context swaps, ciphertext bit flips, and type mismatches.
#[test]
fn aead_rejects_aad_tamper_bit_flips_and_codec_mismatch() {
    let keys = VaultKeys::derive(&sample_secret(), "1234", &sample_salt()).expect("derive");
    let record = sample_record();
    let ct1 = keys.seal_json("patient:pat-a", &record).expect("seal 1");
    let ct2 = keys.seal_json("patient:pat-a", &record).expect("seal 2");

    // Nonce randomization ensures distinct ciphertexts and zero plaintext PHI leakage.
    assert_ne!(ct1, ct2);
    for needle in [b"Asha Kumari".as_slice(), b"Penicillin"] {
        assert!(!ct1.windows(needle.len()).any(|w| w == needle));
    }

    // Wrong AAD context (e.g. row swap between pat-a and pat-b) must fail authentication.
    assert!(matches!(
        keys.open_json::<SampleRecord>("patient:pat-b", &ct1),
        Err(VaultError::Crypto)
    ));

    // Flipping a bit or truncating the envelope must fail authentication.
    let mut tampered = ct1.clone();
    let last = tampered.len() - 1;
    tampered[last] ^= 0x01;
    assert!(matches!(
        keys.open_json::<SampleRecord>("patient:pat-a", &tampered),
        Err(VaultError::Crypto)
    ));
    assert!(matches!(
        keys.open_json::<SampleRecord>("patient:pat-a", &ct1[..8]),
        Err(VaultError::Crypto)
    ));

    // Valid ciphertext opened into an incompatible Rust type returns Codec error.
    assert!(matches!(
        keys.open_json::<u64>("patient:pat-a", &ct1),
        Err(VaultError::Codec)
    ));
}

/// Verifies blind indexes are deterministic, normalize formatting, and separate domains and keys.
#[test]
fn blind_index_determinism_normalization_and_domain_separation() {
    let keys = VaultKeys::derive(&sample_secret(), "1234", &sample_salt()).expect("derive");
    let other_keys = VaultKeys::derive(&sample_secret(), "5678", &sample_salt()).expect("other");

    let uhid_a = keys.blind_index("uhid", "  rh-000123 ");
    let uhid_b = keys.blind_index("uhid", "RH-000123");
    assert_eq!(uhid_a, uhid_b);
    assert_hex_64(&uhid_a);

    let phone_a = keys.blind_index("phone", "(987) 654-3210");
    let phone_b = keys.blind_index("phone", "9876543210");
    assert_eq!(phone_a, phone_b);
    assert_hex_64(&phone_a);

    // Same token under different domains or keys must produce distinct HMAC digests.
    assert_ne!(phone_b, keys.blind_index("uhid", "9876543210"));
    assert_ne!(uhid_a, other_keys.blind_index("uhid", "RH-000123"));
}

/// Verifies SHA-256 audit chain hashes are deterministic and detect link or ciphertext tampering.
#[test]
fn audit_chain_hash_is_deterministic_and_tamper_evident() {
    let genesis = "0".repeat(64);
    let h1 = chain_hash(&genesis, b"ciphertext-entry-1");
    assert_eq!(h1, chain_hash(&genesis, b"ciphertext-entry-1"));
    assert_hex_64(&h1);

    let h2 = chain_hash(&h1, b"ciphertext-entry-2");
    assert_ne!(h1, h2);
    assert_ne!(h2, chain_hash(&genesis, b"ciphertext-entry-2"));
    assert_ne!(h2, chain_hash(&h1, b"ciphertext-entry-2-tampered"));
}

/// Verifies `init_schema` applies WAL, FULL sync, `secure_delete`, `foreign_keys`, and tables.
#[test]
fn schema_initialization_enforces_security_pragmas_and_tables() {
    let dir = tempdir().expect("tempdir");
    let conn = Connection::open(dir.path().join("vault.db")).expect("open sqlite");

    init_schema(&conn).expect("first init_schema");
    init_schema(&conn).expect("second init_schema is idempotent");

    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode", [], |r| r.get(0))
        .expect("journal_mode");
    assert_eq!(journal_mode.to_ascii_lowercase(), "wal");
    for (pragma, expected) in [
        ("synchronous", 2),
        ("secure_delete", 1),
        ("foreign_keys", 1),
    ] {
        let val: i64 = conn
            .query_row(&format!("PRAGMA {pragma}"), [], |r| r.get(0))
            .expect(pragma);
        assert_eq!(val, expected, "{pragma} mismatch");
    }

    let tables = sqlite_names(
        &conn,
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    );
    let expected_tables = BTreeSet::from([
        "vault_meta".to_owned(),
        "cached_patients".to_owned(),
        "offline_id_blocks".to_owned(),
        "sync_outbox".to_owned(),
        "offline_audit".to_owned(),
    ]);
    assert_eq!(tables, expected_tables);

    let indexes = sqlite_names(
        &conn,
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'",
    );
    let expected_indexes = BTreeSet::from([
        "idx_cached_patients_uhid".to_owned(),
        "idx_cached_patients_phone".to_owned(),
        "idx_sync_outbox_status".to_owned(),
    ]);
    assert_eq!(indexes, expected_indexes);

    // `vault_meta` CHECK (id = 1) must reject non-singleton rows.
    let bad_row = conn.execute(
        "INSERT INTO vault_meta \
         (id, salt, device_id, tenant_id, server_origin, key_canary, revoked, paired_at) \
         VALUES (2, X'01', 'd', 't', 'https://example', X'02', 0, '2026-01-01T00:00:00Z')",
        [],
    );
    assert!(bad_row.is_err(), "vault_meta must enforce id = 1");
}

/// Verifies public vault DTOs serialize/deserialize cleanly and `VaultError` displays safely.
#[test]
fn public_types_round_trip_serde_and_error_messages() {
    let pairing = DevicePairing {
        device_id: Uuid::new_v4(),
        tenant_id: Uuid::new_v4(),
        server_origin: "https://clinic.medbrains.example".to_owned(),
    };
    let block = OfflineIdBlock {
        tenant_id: pairing.tenant_id,
        kind: "uhid".to_owned(),
        prefix: "RH-".to_owned(),
        next_seq: 900_001,
        max_seq: 900_100,
        pad_width: 6,
    };
    let mutation = QueuedMutation {
        mutation_id: Uuid::new_v4(),
        endpoint: "/api/patients".to_owned(),
        method: "POST".to_owned(),
        payload: json!({"uhid": "RH-900001"}),
        attempts: 1,
        created_at: "2026-12-14T11:00:00Z".to_owned(),
    };
    let status = VaultStatus {
        device_id: pairing.device_id,
        server_origin: pairing.server_origin.clone(),
        cached_patients: 4,
        pending_mutations: 2,
        audit_entries: 9,
    };
    assert_json_round_trip(&pairing);
    assert_json_round_trip(&block);
    assert_json_round_trip(&mutation);
    assert_json_round_trip(&status);

    for (err, expected) in [
        (VaultError::InvalidCredentials, "invalid vault credentials"),
        (VaultError::DeviceRevoked, "device pairing has been revoked"),
        (
            VaultError::IdBlockExhausted("uhid".to_owned()),
            "offline id block 'uhid' is exhausted",
        ),
        (
            VaultError::IdBlockMissing("opd_token".to_owned()),
            "offline id block 'opd_token' is not installed",
        ),
        (VaultError::Crypto, "vault cryptographic failure"),
        (VaultError::Codec, "vault payload serialization error"),
    ] {
        assert_eq!(err.to_string(), expected);
    }
}

/// Ensures chaining audit hashes across sequential entries changes when any field mutates.
#[test]
fn audit_chain_detects_order_and_payload_mutation() {
    let first = chain_hash("0000", b"pair:dev-1");
    let second = chain_hash(&first, b"put:pat-1");
    let tampered = chain_hash(&first, b"put:pat-2");
    assert_ne!(first, second);
    assert_ne!(second, tampered);
    assert_eq!(second.len(), 64);
}
