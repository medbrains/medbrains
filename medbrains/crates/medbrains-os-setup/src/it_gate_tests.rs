//! Unit tests for HIPAA/NABH idle lock policy (`O4`/`H18`) and Plan O13 IT action gate.
#![cfg(test)]

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::json;

use super::{
    DEFAULT_IDLE_LOCK_SECS, GateDenial, ItGateState, MAX_IDLE_LOCK_SECS, MIN_IDLE_LOCK_SECS,
    file_present_or_err, load_idle_lock_secs, parse_idle_lock_secs, route_security_with,
};

/// Idle lock clamps `60..=900`, enforces enrolment before locking, persists lock, and tests backoff.
#[test]
fn idle_lock_enrolment_restart_persistence_and_exponential_lockout() {
    assert_eq!(parse_idle_lock_secs(None), DEFAULT_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("0")), MIN_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("420\n")), 420);
    assert_eq!(parse_idle_lock_secs(Some("999999")), MAX_IDLE_LOCK_SECS);
    assert_eq!(parse_idle_lock_secs(Some("off")), MIN_IDLE_LOCK_SECS);
    let dir = std::env::temp_dir().join(format!("mb-it-gate-{}", std::process::id()));
    drop(std::fs::remove_dir_all(&dir));
    assert!(std::fs::create_dir_all(&dir).is_ok());
    assert_eq!(load_idle_lock_secs(&dir.join("m")), DEFAULT_IDLE_LOCK_SECS);
    assert_eq!(load_idle_lock_secs(&dir), MIN_IDLE_LOCK_SECS);
    assert!(!file_present_or_err(&dir.join("m")) && file_present_or_err(&dir));

    let (idle, pin, marker, mut now) =
        (dir.join("i"), dir.join("p"), dir.join("l"), Instant::now());
    let p = (idle.as_path(), pin.as_path(), marker.as_path());
    assert!(std::fs::write(&idle, "120\n").is_ok());
    let shared = Mutex::new(ItGateState::from_marker(&marker, now));
    let req = |u, b, t| route_security_with(&shared, "POST", u, &b, p, t);
    let st = |u, b, t| req(u, b, t).map_or(0, |(s, _)| s);
    let pin_ok = json!({ "new_credential": "IT-Admin-9876!" });
    assert_eq!(st("/security/lock", json!({}), now), 403);
    assert_eq!(
        st("/security/it-pin", json!({ "new_credential": "x" }), now),
        422
    );
    assert_eq!(st("/security/it-pin", pin_ok, now), 200);
    assert_eq!(
        st(
            "/security/it-pin",
            json!({ "new_credential": "New-Pass-99!" }),
            now
        ),
        403
    );

    let over = now + Duration::from_secs(121);
    assert_eq!(
        req("/security/activity", json!({}), over),
        Some((200, json!({ "locked": true })))
    );
    assert!(ItGateState::from_marker(&marker, over).locked);
    assert_eq!(st("/security/unlock", json!({}), over), 403);
    assert_eq!(
        st(
            "/security/unlock",
            json!({ "it_credential": "IT-Admin-9876!" }),
            over
        ),
        200
    );
    assert!(!marker.exists());

    let h = std::fs::read_to_string(&pin).unwrap_or_default();
    let mut g = ItGateState::from_marker(&marker, now);
    let (ok, bad) = (Some("IT-Admin-9876!"), Some("bad"));
    assert_eq!(
        g.verify_with_hash(&h, None, now),
        Err(GateDenial::AuthRequired)
    );
    assert_eq!(
        g.verify_with_hash("x", ok, now),
        Err(GateDenial::CredentialUnreadable)
    );
    assert_eq!(
        g.verify_with_hash(&h, bad, now),
        Err(GateDenial::InvalidCredential)
    );
    assert_eq!(
        g.verify_with_hash(&h, bad, now),
        Err(GateDenial::InvalidCredential)
    );
    for w in [30u64, 60, 120, 240, 300] {
        assert_eq!(
            g.verify_with_hash(&h, bad, now),
            Err(GateDenial::InvalidCredential)
        );
        assert_eq!(
            g.verify_with_hash(&h, ok, now),
            Err(GateDenial::LockedOut(w))
        );
        now += Duration::from_secs(w + 1);
    }
    assert_eq!(g.verify_with_hash(&h, ok, now), Ok(()));
    assert_eq!(
        g.verify_with_hash(&h, bad, now),
        Err(GateDenial::InvalidCredential)
    );
    assert_eq!(g.verify_with_hash(&h, ok, now), Ok(()));
    assert!(std::fs::remove_dir_all(&dir).is_ok());
}
