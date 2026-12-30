#![cfg(test)]
#![allow(clippy::unwrap_used, clippy::expect_used)]

//! Unit tests for `DeviceKeyStore`, `InMemoryKeyStore`, `OsKeyStore`, and base64 codec edge cases.

use crate::keystore::{decode_base64, encode_base64};
use crate::{DeviceKeyStore, InMemoryKeyStore, OsKeyStore, VaultError};

/// Asserts that `encode_base64` and `decode_base64` match `expected_b64` and round-trip cleanly.
fn assert_b64_vector(raw: &[u8], expected_b64: &str) {
    let encoded = encode_base64(raw);
    assert_eq!(encoded.as_str(), expected_b64);
    let decoded = decode_base64(&encoded).expect("decode valid base64");
    assert_eq!(decoded.as_slice(), raw);
}

/// Asserts that saving, loading, and deleting with `bad_account` fails with `VaultError::KeyStore`.
fn assert_invalid_account_rejected(store: &dyn DeviceKeyStore, bad_account: &str) {
    assert!(matches!(
        store.save_wrapped_key(bad_account, &[0x11; 32]),
        Err(VaultError::KeyStore(_))
    ));
    assert!(matches!(
        store.load_wrapped_key(bad_account),
        Err(VaultError::KeyStore(_))
    ));
    assert!(matches!(
        store.delete_wrapped_key(bad_account),
        Err(VaultError::KeyStore(_))
    ));
}

/// Verifies `InMemoryKeyStore` missing, save, load, overwrite, isolation, delete, and Debug redaction.
#[test]
fn in_memory_keystore_full_lifecycle_and_redaction() {
    let store = InMemoryKeyStore::new();
    let acct_a = "device-01:wrapped-key";
    let acct_b = "device-02:wrapped-key";

    // Missing keys return Ok(None) and deleting a missing key is idempotent.
    assert_eq!(store.load_wrapped_key(acct_a).expect("missing a"), None);
    store
        .delete_wrapped_key(acct_a)
        .expect("idempotent delete missing");

    // Save + load exact wrapped key bytes for two distinct accounts.
    let key_a_v1 = [0xAB; 32];
    let key_b = [0x42; 48];
    store
        .save_wrapped_key(acct_a, &key_a_v1)
        .expect("save a v1");
    store.save_wrapped_key(acct_b, &key_b).expect("save b");

    assert_eq!(
        store
            .load_wrapped_key(acct_a)
            .expect("load a v1")
            .as_deref()
            .map(Vec::as_slice),
        Some(key_a_v1.as_slice())
    );
    assert_eq!(
        store
            .load_wrapped_key(acct_b)
            .expect("load b")
            .as_deref()
            .map(Vec::as_slice),
        Some(key_b.as_slice())
    );

    // Debug output must never leak key bytes or account names.
    assert_eq!(format!("{store:?}"), "InMemoryKeyStore([REDACTED])");

    // Overwrite replaces previous bytes without affecting sibling accounts.
    let key_a_v2 = [0xCD; 32];
    store
        .save_wrapped_key(acct_a, &key_a_v2)
        .expect("overwrite a v2");
    assert_eq!(
        store
            .load_wrapped_key(acct_a)
            .expect("load a v2")
            .as_deref()
            .map(Vec::as_slice),
        Some(key_a_v2.as_slice())
    );
    assert_eq!(
        store
            .load_wrapped_key(acct_b)
            .expect("load b intact")
            .as_deref()
            .map(Vec::as_slice),
        Some(key_b.as_slice())
    );

    // Delete removes only the targeted key and second delete succeeds idempotently.
    store.delete_wrapped_key(acct_a).expect("delete a");
    store
        .delete_wrapped_key(acct_a)
        .expect("second delete a idempotent");
    assert_eq!(store.load_wrapped_key(acct_a).expect("gone a"), None);
    assert_eq!(
        store
            .load_wrapped_key(acct_b)
            .expect("b still present")
            .as_deref()
            .map(Vec::as_slice),
        Some(key_b.as_slice())
    );

    // Empty wrapped key slice also round-trips cleanly.
    store.save_wrapped_key(acct_a, &[]).expect("save empty");
    assert_eq!(
        store
            .load_wrapped_key(acct_a)
            .expect("load empty")
            .as_deref()
            .map(Vec::as_slice),
        Some([].as_slice())
    );
}

/// Verifies identifier injection, path traversal, and oversize names are refused everywhere.
#[test]
fn keystore_rejects_malicious_or_oversize_identifiers() {
    let mem = InMemoryKeyStore::default();
    let os = OsKeyStore::default();
    let too_long = "a".repeat(129);
    let max_ok = "a".repeat(128);

    for bad in [
        "",
        "../escape",
        "dir/sub",
        "dir\\sub",
        "bad;rm -rf /",
        "acct$(whoami)",
        "acct`id`",
        "space name",
        "quote\"here",
        "line\nbreak",
        too_long.as_str(),
    ] {
        assert_invalid_account_rejected(&mem, bad);
        assert_invalid_account_rejected(&os, bad);
        assert!(matches!(OsKeyStore::new(bad), Err(VaultError::KeyStore(_))));
    }

    // Boundary: exactly 128 valid characters succeeds.
    mem.save_wrapped_key(&max_ok, &[0x55; 16])
        .expect("128-char account accepted");
    assert_eq!(
        mem.load_wrapped_key(&max_ok)
            .expect("load 128")
            .as_deref()
            .map(Vec::as_slice),
        Some([0x55; 16].as_slice())
    );
}

/// Verifies `OsKeyStore` defaults, custom service validation, and safe error display strings.
#[test]
fn os_keystore_configuration_and_error_display() {
    let default_store = OsKeyStore::default();
    assert_eq!(default_store.service(), "com.medbrains.desktop.vault");

    let custom = OsKeyStore::new("com.medbrains.clinic-lite:v1").expect("valid custom service");
    assert_eq!(custom.service(), "com.medbrains.clinic-lite:v1");

    assert_eq!(
        VaultError::UnsupportedOs.to_string(),
        "os keystore unsupported on this platform"
    );
    assert_eq!(
        VaultError::KeyStore("keychain locked".to_owned()).to_string(),
        "vault keystore error: keychain locked"
    );

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        assert!(matches!(
            default_store.save_wrapped_key("dev-1", &[1, 2, 3]),
            Err(VaultError::UnsupportedOs)
        ));
        assert!(matches!(
            default_store.load_wrapped_key("dev-1"),
            Err(VaultError::UnsupportedOs)
        ));
        assert!(matches!(
            default_store.delete_wrapped_key("dev-1"),
            Err(VaultError::UnsupportedOs)
        ));
    }
}

/// Verifies RFC 4648 base64 test vectors, padding boundaries, full binary range, and strict rejection.
#[test]
fn base64_rfc4648_vectors_binary_roundtrip_and_malformed_rejection() {
    // RFC 4648 Section 10 test vectors covering 0, 1, and 2 padding byte cases.
    assert_b64_vector(b"", "");
    assert_b64_vector(b"f", "Zg==");
    assert_b64_vector(b"fo", "Zm8=");
    assert_b64_vector(b"foo", "Zm9v");
    assert_b64_vector(b"foob", "Zm9vYg==");
    assert_b64_vector(b"fooba", "Zm9vYmE=");
    assert_b64_vector(b"foobar", "Zm9vYmFy");

    // Exhaustive all-256-byte binary payload plus 32-byte and 33-byte wrapped keys.
    let all_bytes: Vec<u8> = (0u8..=255).collect();
    let encoded = encode_base64(&all_bytes);
    assert_eq!(encoded.len(), 344);
    assert_eq!(
        decode_base64(&encoded)
            .expect("decode 256 bytes")
            .as_slice(),
        all_bytes.as_slice()
    );

    for len in [1usize, 2, 3, 15, 16, 31, 32, 33, 64] {
        let sample: Vec<u8> = (0..len)
            .map(|i| u8::try_from((i * 37 + 13) % 256).expect("byte"))
            .collect();
        let b64 = encode_base64(&sample);
        assert_eq!(
            decode_base64(&b64).expect("roundtrip").as_slice(),
            sample.as_slice()
        );
    }

    // Strict rejection of invalid lengths, invalid characters, misplaced padding, and non-zero pad bits.
    for invalid in [
        "Z", "Zg", "Zg=", "Zg===", "@@@@", "Zm9!", "Zm9v\n", "Zm9v ", "Zm9-", "Zm9_", "=AAA",
        "A=AA", "AA=A", "====", "Zg==AAAA", "Zm8=AAAA", "AB==", "AAB=",
    ] {
        assert!(
            matches!(decode_base64(invalid), Err(VaultError::Codec)),
            "invalid base64 should fail: {invalid:?}"
        );
    }
}

/// Verifies `InMemoryKeyStore` is safe under concurrent multi-threaded save/load/delete traffic.
#[test]
fn in_memory_keystore_supports_concurrent_thread_access() {
    use std::sync::Arc;
    use std::thread;

    let store = Arc::new(InMemoryKeyStore::new());
    let mut handles = Vec::new();
    for worker in 0u8..8 {
        let ks = Arc::clone(&store);
        handles.push(thread::spawn(move || {
            let acct = format!("worker-{worker}:key");
            let key = [worker.wrapping_add(1); 32];
            ks.save_wrapped_key(&acct, &key).expect("save");
            let loaded = ks.load_wrapped_key(&acct).expect("load");
            assert_eq!(loaded.as_deref().map(Vec::as_slice), Some(key.as_slice()));
            ks.delete_wrapped_key(&acct).expect("delete");
            assert_eq!(ks.load_wrapped_key(&acct).expect("after delete"), None);
        }));
    }
    for handle in handles {
        handle.join().expect("worker thread panicked");
    }
}

/// Verifies `DeviceKeyStore` works cleanly behind a trait object (`&dyn DeviceKeyStore`).
#[test]
fn device_keystore_trait_object_dispatch_roundtrip() {
    let mem = InMemoryKeyStore::new();
    let store: &dyn DeviceKeyStore = &mem;
    let wrapped = [0x9E; 64];

    assert_eq!(store.load_wrapped_key("pc:primary").expect("missing"), None);
    store
        .save_wrapped_key("pc:primary", &wrapped)
        .expect("save via trait object");
    assert_eq!(
        store
            .load_wrapped_key("pc:primary")
            .expect("load via trait object")
            .as_deref()
            .map(Vec::as_slice),
        Some(wrapped.as_slice())
    );
    store
        .delete_wrapped_key("pc:primary")
        .expect("delete via trait object");
    assert_eq!(store.load_wrapped_key("pc:primary").expect("deleted"), None);
}

/// Verifies large wrapped blobs and non-ASCII identifier rejection behave safely.
#[test]
fn large_blob_base64_and_non_ascii_identifier_safety() {
    let store = InMemoryKeyStore::new();
    let blob: Vec<u8> = (0usize..4096)
        .map(|i| u8::try_from((i * 131 + 7) % 256).expect("byte"))
        .collect();
    let b64 = encode_base64(&blob);
    assert_eq!(b64.len(), 4096usize.div_ceil(3) * 4);
    assert_eq!(
        decode_base64(&b64).expect("decode 4KB").as_slice(),
        blob.as_slice()
    );

    store
        .save_wrapped_key("device.01_backup", &blob)
        .expect("save 4KB");
    assert_eq!(
        store
            .load_wrapped_key("device.01_backup")
            .expect("load 4KB")
            .as_deref()
            .map(Vec::as_slice),
        Some(blob.as_slice())
    );

    // Non-ASCII / Unicode homoglyphs must be rejected as keystore identifiers.
    for bad in ["dev\u{00e9}", "clinic-\u{0939}", "id\0null"] {
        assert_invalid_account_rejected(&store, bad);
    }

    // `OsKeyStore` supports Clone and PartialEq without leaking secrets.
    let ks_a = OsKeyStore::new("com.medbrains.desktop.test").expect("valid");
    let ks_b = ks_a.clone();
    assert_eq!(ks_a, ks_b);
}
