//! Unit tests for HIPAA/NABH idle lock policy (`O4`/`H18`) and Plan O13 IT action gate.
#![cfg(test)]

use std::sync::Mutex;
use std::time::{Duration, Instant};

use argon2::{Argon2, PasswordHasher};
use serde_json::json;

use super::{
    DEFAULT_IDLE_LOCK_SECS, GateDenial, ItGateState, MAX_IDLE_LOCK_SECS, MIN_IDLE_LOCK_SECS,
    SessionLockState, file_present_or_err, load_idle_lock_secs, parse_idle_lock_secs,
    route_security_with,
};

/// Hashes a test IT credential using Argon2id.
fn hash_pin(pin: &str) -> Result<String, String> {
    Argon2::default()
        .hash_password(pin.as_bytes())
        .map(|h| h.to_string())
        .map_err(|e| e.to_string())
}

/// Idle lock clamps `60..=900`, fails closed on unreadable files, and persists lock across restart.
#[test]
fn idle_lock_policy_bounds_restart_persistence_and_overdue_activity() {
    let cases = [
        (None, DEFAULT_IDLE_LOCK_SECS),
        (Some("0"), MIN_IDLE_LOCK_SECS),
        (Some("420\n"), 420),
        (Some("999999"), MAX_IDLE_LOCK_SECS),
        (Some("off"), MIN_IDLE_LOCK_SECS),
    ];
    assert!(cases.iter().all(|(r, w)| parse_idle_lock_secs(*r) == *w));
    let dir = std::env::temp_dir().join(format!("mb-idle-lock-{}", std::process::id()));
    drop(std::fs::remove_dir_all(&dir));
    assert!(std::fs::create_dir_all(&dir).is_ok());
    assert_eq!(
        load_idle_lock_secs(&dir.join("missing")),
        DEFAULT_IDLE_LOCK_SECS
    );
    assert_eq!(load_idle_lock_secs(&dir), MIN_IDLE_LOCK_SECS);
    assert!(!file_present_or_err(&dir.join("missing-pin")) && file_present_or_err(&dir));
    let (idle, pin, marker) = (dir.join("idle"), dir.join("pin"), dir.join("locked"));
    let p = (idle.as_path(), pin.as_path(), marker.as_path());
    assert!(std::fs::write(&idle, "120\n").is_ok());
    let (gate, over) = (
        Mutex::new(ItGateState::default()),
        Instant::now() + Duration::from_secs(121),
    );
    let call = |u| route_security_with(&gate, "POST", u, &json!({}), p, over);
    assert_eq!(
        call("/security/activity"),
        Some((200, json!({ "locked": true })))
    );
    assert!(SessionLockState::from_marker(&marker, over).locked);
    assert_eq!(call("/security/unlock").map(|(s, _)| s), Some(403));
    assert!(std::fs::remove_dir_all(&dir).is_ok());
}

/// O13 IT gate verifies Argon2id credentials, enforces exponential backoff (30s..300s), and resets.
#[test]
fn it_gate_exponential_lockout_reset_and_strict_unlock() -> Result<(), String> {
    let (hash, mut now, mut g) = (
        hash_pin("IT-Admin-9876!")?,
        Instant::now(),
        ItGateState::default(),
    );
    let (ok_c, bad_c) = (Some("IT-Admin-9876!"), Some("wrong"));
    assert_eq!(
        g.verify_with_hash(&hash, None, now),
        Err(GateDenial::AuthRequired)
    );
    assert_eq!(
        g.verify_with_hash("bad", ok_c, now),
        Err(GateDenial::CredentialUnreadable)
    );
    assert_eq!(
        g.verify_with_hash(&hash, bad_c, now),
        Err(GateDenial::InvalidCredential)
    );
    assert_eq!(
        g.verify_with_hash(&hash, bad_c, now),
        Err(GateDenial::InvalidCredential)
    );
    for want in [30u64, 60, 120, 240, 300] {
        assert_eq!(
            g.verify_with_hash(&hash, bad_c, now),
            Err(GateDenial::InvalidCredential)
        );
        assert_eq!(
            g.verify_with_hash(&hash, ok_c, now),
            Err(GateDenial::LockedOut {
                retry_after_secs: want
            })
        );
        now += Duration::from_secs(want + 1);
    }
    assert_eq!(g.verify_with_hash(&hash, ok_c, now), Ok(()));
    assert_eq!(
        g.verify_with_hash(&hash, bad_c, now),
        Err(GateDenial::InvalidCredential)
    );
    assert_eq!(g.verify_with_hash(&hash, ok_c, now), Ok(()));
    let dir = std::env::temp_dir().join(format!("mb-it-gate-{}", std::process::id()));
    drop(std::fs::remove_dir_all(&dir));
    assert!(std::fs::create_dir_all(&dir).is_ok());
    let (idle, pin, marker) = (dir.join("idle"), dir.join("pin"), dir.join("locked"));
    let p = (idle.as_path(), pin.as_path(), marker.as_path());
    assert!(std::fs::write(&pin, &hash).is_ok());
    let s = Mutex::new(ItGateState::default());
    let _ = route_security_with(&s, "POST", "/security/lock", &json!({}), p, now);
    let body = json!({ "it_credential": "IT-Admin-9876!" });
    let res = route_security_with(&s, "POST", "/security/unlock", &body, p, now);
    assert_eq!(res, Some((200, json!({ "locked": false }))));
    assert!(!marker.exists() && std::fs::remove_dir_all(&dir).is_ok());
    Ok(())
}
