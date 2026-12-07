//! Unit tests for HIPAA/NABH idle lock policy (`O4`/`H18`) and Plan O13 IT action gate.

use std::time::{Duration, Instant};

use argon2::{Argon2, PasswordHasher};

use super::{
    DEFAULT_IDLE_LOCK_SECS, GateDenial, ItGateState, MAX_IDLE_LOCK_SECS, MIN_IDLE_LOCK_SECS,
    SessionLockState, is_severe_update_action, load_idle_lock_secs, parse_idle_lock_secs,
};

/// Hashes a test IT credential using Argon2id.
fn hash_pin(pin: &str) -> Result<String, String> {
    Argon2::default()
        .hash_password(pin.as_bytes())
        .map(|h| h.to_string())
        .map_err(|e| e.to_string())
}

/// Idle lock clamps valid values to `60..=900` and fails closed on corrupt inputs.
#[test]
fn idle_lock_policy_bounds_and_session_state_transitions() {
    assert_eq!(parse_idle_lock_secs(None), DEFAULT_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("")), DEFAULT_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("0")), MIN_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("15")), MIN_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("420\n")), 420);
    assert_eq!(parse_idle_lock_secs(Some("999999")), MAX_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("off")), MIN_IDLE_LOCK_SECS);
    let missing = std::env::temp_dir().join("mb-nonexistent-idle-lock-file");
    assert_eq!(load_idle_lock_secs(&missing), DEFAULT_IDLE_LOCK_SECS);

    let (t0, timeout) = (Instant::now(), Duration::from_secs(300));
    let mut lock = SessionLockState::new(t0);
    assert!(!lock.tick(t0 + Duration::from_secs(299), timeout));
    lock.record_activity(t0 + Duration::from_secs(200));
    assert!(!lock.tick(t0 + Duration::from_secs(499), timeout));
    assert!(lock.tick(t0 + Duration::from_secs(500), timeout));
    lock.record_activity(t0 + Duration::from_secs(501));
    assert!(lock.locked);
    lock.unlock(t0 + Duration::from_secs(505));
    assert!(!lock.locked);
    lock.lock_now();
    assert!(lock.locked);
}

/// O13 IT gate verifies Argon2id credentials, enforces lockout backoff, and fails closed on corrupt hashes.
#[test]
fn it_gate_verifies_argon2_enforces_lockout_and_fails_closed() -> Result<(), String> {
    assert!(is_severe_update_action("apply") && is_severe_update_action("go-back"));
    assert!(!is_severe_update_action("install") && !is_severe_update_action("usb"));
    let (hash, t0, mut gate) = (
        hash_pin("IT-Admin-9876!")?,
        Instant::now(),
        ItGateState::default(),
    );
    assert_eq!(
        gate.verify_with_hash(&hash, None, t0),
        Err(GateDenial::AuthRequired)
    );
    assert_eq!(
        gate.verify_with_hash("bad", Some("IT-Admin-9876!"), t0),
        Err(GateDenial::CredentialUnreadable)
    );
    for _ in 0..3 {
        assert_eq!(
            gate.verify_with_hash(&hash, Some("wrong"), t0),
            Err(GateDenial::InvalidCredential)
        );
    }
    let during = gate.verify_with_hash(&hash, Some("IT-Admin-9876!"), t0 + Duration::from_secs(5));
    assert!(matches!(during, Err(GateDenial::LockedOut { .. })));
    assert_eq!(
        gate.verify_with_hash(&hash, Some("IT-Admin-9876!"), t0 + Duration::from_secs(31)),
        Ok(())
    );

    let dir = std::env::temp_dir().join(format!("mb-it-gate-{}", std::process::id()));
    drop(std::fs::remove_dir_all(&dir));
    assert!(std::fs::create_dir_all(&dir).is_ok());
    let pin_file = dir.join("it-action-pin.hash");
    assert_eq!(gate.authorize_from_file(&pin_file, None, t0), Ok(()));
    assert!(std::fs::write(&pin_file, &hash).is_ok());
    let t1 = t0 + Duration::from_secs(40);
    assert_eq!(
        gate.authorize_from_file(&pin_file, None, t1),
        Err(GateDenial::AuthRequired)
    );
    assert_eq!(
        gate.authorize_from_file(&pin_file, Some("IT-Admin-9876!"), t1),
        Ok(())
    );
    assert!(std::fs::remove_dir_all(&dir).is_ok());
    Ok(())
}
