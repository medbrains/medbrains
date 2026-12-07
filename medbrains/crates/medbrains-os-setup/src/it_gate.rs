//! HIPAA/NABH idle screen lock policy (`O4`/`H18`) and Plan O13 IT-only gate for severe OS actions.
//!
//! Guards destructive operations (`POST /power`, `POST /update/action` for `apply`/`go-back`,
//! and `POST /update/settings`) with an Argon2id IT credential and exponential lockout backoff once
//! enrolled at `IT_PIN_HASH_FILE`, and enforces bounded workstation idle auto-lock (`60s..=900s`).

use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use argon2::{Argon2, PasswordHash, PasswordVerifier};
use serde_json::{Value, json};

use crate::{answer, field, machine, updates};

const IDLE_LOCK_FILE: &str = "/var/lib/medbrains-settings/idle-lock-seconds";
const IT_PIN_HASH_FILE: &str = "/var/lib/medbrains-settings/it-action-pin.hash";
const DEFAULT_IDLE_LOCK_SECS: u64 = 300;
const MIN_IDLE_LOCK_SECS: u64 = 60;
const MAX_IDLE_LOCK_SECS: u64 = 900;
const SHORT_LOCKOUT: Duration = Duration::from_secs(30);
const LONG_LOCKOUT: Duration = Duration::from_secs(300);

/// Parses an idle lock timeout setting, clamping valid values to `60..=900` seconds.
/// Absent defaults to `300s`; corrupt values fail closed to `60s`.
#[must_use]
fn parse_idle_lock_secs(raw: Option<&str>) -> u64 {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_IDLE_LOCK_SECS;
    };
    trimmed.parse::<u64>().map_or(MIN_IDLE_LOCK_SECS, |s| {
        s.clamp(MIN_IDLE_LOCK_SECS, MAX_IDLE_LOCK_SECS)
    })
}

/// Loads the host's bounded idle lock timeout; non-`NotFound` I/O errors fail closed to `60s`.
#[must_use]
fn load_idle_lock_secs(path: &Path) -> u64 {
    match fs::read_to_string(path) {
        Ok(text) => parse_idle_lock_secs(Some(&text)),
        Err(err) if err.kind() == ErrorKind::NotFound => DEFAULT_IDLE_LOCK_SECS,
        Err(_) => MIN_IDLE_LOCK_SECS,
    }
}

/// Pure monotonic workstation idle screen-lock state machine (`O4`/`H18`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct SessionLockState {
    last_activity: Instant,
    locked: bool,
}
impl Default for SessionLockState {
    fn default() -> Self {
        Self::new(Instant::now())
    }
}
impl SessionLockState {
    /// Starts an unlocked session with activity recorded at `now`.
    #[must_use]
    const fn new(now: Instant) -> Self {
        Self {
            last_activity: now,
            locked: false,
        }
    }
    /// Evaluates idle timeout at `now`, locking once inactivity reaches `timeout`.
    fn tick(&mut self, now: Instant, timeout: Duration) -> bool {
        if !self.locked && now.saturating_duration_since(self.last_activity) >= timeout {
            self.locked = true;
        }
        self.locked
    }
    /// Records pointer/keyboard activity; ignored while locked so input alone never unlocks.
    const fn record_activity(&mut self, now: Instant) {
        if !self.locked {
            self.last_activity = now;
        }
    }
    /// Immediately locks the workstation (manual lock / badge tap-out).
    const fn lock_now(&mut self) {
        self.locked = true;
    }
    /// Unlocks the workstation after authentication and resets the idle clock.
    const fn unlock(&mut self, now: Instant) {
        self.locked = false;
        self.last_activity = now;
    }
}

/// Reason a severe OS action was denied by the Plan O13 IT gate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GateDenial {
    AuthRequired,
    InvalidCredential,
    LockedOut { retry_after_secs: u64 },
    CredentialUnreadable,
}

impl GateDenial {
    /// Converts a denial into `(HTTP status, JSON body)` for the setup socket.
    #[must_use]
    fn response(self) -> (u16, Value) {
        let (code, error) = match self {
            Self::AuthRequired => ("it_auth_required", "IT sign-in required."),
            Self::InvalidCredential => ("it_auth_invalid", "IT credential mismatch."),
            Self::CredentialUnreadable => ("it_auth_unavailable", "IT credential unreadable."),
            Self::LockedOut { retry_after_secs } => {
                return (
                    429,
                    json!({ "code": "it_auth_locked", "retry_after_secs": retry_after_secs, "error": "Too many failed IT attempts." }),
                );
            }
        };
        (403, json!({ "code": code, "error": error }))
    }
}

/// Brute-force lockout and workstation idle-lock state for the Plan O13 IT gate.
#[derive(Debug, Default)]
pub(crate) struct ItGateState {
    failed_attempts: u32,
    lockout_until: Option<Instant>,
    session: SessionLockState,
}

impl ItGateState {
    /// Verifies `secret` against a PHC Argon2id `hash_text` with exponential lockout backoff.
    fn verify_with_hash(
        &mut self,
        hash_text: &str,
        secret: Option<&str>,
        now: Instant,
    ) -> Result<(), GateDenial> {
        if let Some(until) = self.lockout_until
            && now < until
        {
            let retry_after_secs = until.saturating_duration_since(now).as_secs().max(1);
            return Err(GateDenial::LockedOut { retry_after_secs });
        }
        let parsed =
            PasswordHash::new(hash_text.trim()).map_err(|_| GateDenial::CredentialUnreadable)?;
        let Some(cred) = secret.filter(|s| !s.is_empty()) else {
            return Err(GateDenial::AuthRequired);
        };
        if Argon2::default()
            .verify_password(cred.as_bytes(), &parsed)
            .is_ok()
        {
            self.failed_attempts = 0;
            self.lockout_until = None;
            return Ok(());
        }
        self.failed_attempts = self.failed_attempts.saturating_add(1);
        if self.failed_attempts >= 6 {
            self.lockout_until = Some(now + LONG_LOCKOUT);
        } else if self.failed_attempts >= 3 {
            self.lockout_until = Some(now + SHORT_LOCKOUT);
        }
        Err(GateDenial::InvalidCredential)
    }

    /// Checks `pin_path`: absent (`NotFound`) permits pre-enrolment; present or unreadable fails closed.
    fn authorize_from_file(
        &mut self,
        pin_path: &Path,
        secret: Option<&str>,
        now: Instant,
    ) -> Result<(), GateDenial> {
        match fs::read_to_string(pin_path) {
            Ok(hash_text) => self.verify_with_hash(&hash_text, secret, now),
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
            Err(_) => Err(GateDenial::CredentialUnreadable),
        }
    }
}

/// True if an action on `/update/action` is a severe O13 action (`apply` or `go-back`).
#[must_use]
fn is_severe_update_action(action: &str) -> bool {
    matches!(action, "apply" | "go-back")
}

/// True when `pin_path` is enrolled (or unreadable, failing closed to enrolled).
fn is_enrolled(pin_path: &Path) -> bool {
    !matches!(fs::metadata(pin_path), Err(err) if err.kind() == ErrorKind::NotFound)
}

/// Acquires `gate` without panicking on poison.
fn lock_gate(gate: &Mutex<ItGateState>) -> MutexGuard<'_, ItGateState> {
    gate.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Checks the host IT gate for a severe request, returning a denial response if blocked.
fn check_host_gate(gate: &Mutex<ItGateState>, body: &Value) -> Option<(u16, Value)> {
    let secret = body.get("it_credential").and_then(Value::as_str);
    lock_gate(gate)
        .authorize_from_file(Path::new(IT_PIN_HASH_FILE), secret, Instant::now())
        .err()
        .map(GateDenial::response)
}

/// Handles workstation idle-lock endpoints (`/security/policy`, `/activity`, `/lock`, `/unlock`).
fn route_security(
    gate: &Mutex<ItGateState>,
    method: &str,
    path: &str,
    body: &Value,
) -> Option<(u16, Value)> {
    let now = Instant::now();
    match (method, path) {
        ("GET", "/security/policy") => {
            let secs = load_idle_lock_secs(Path::new(IDLE_LOCK_FILE));
            let locked = lock_gate(gate).session.tick(now, Duration::from_secs(secs));
            let enrolled = is_enrolled(Path::new(IT_PIN_HASH_FILE));
            Some((
                200,
                json!({ "idle_lock_seconds": secs, "it_gate_enrolled": enrolled, "locked": locked }),
            ))
        }
        ("POST", "/security/activity") => {
            let limit = Duration::from_secs(load_idle_lock_secs(Path::new(IDLE_LOCK_FILE)));
            let mut st = lock_gate(gate);
            if !st.session.tick(now, limit) {
                st.session.record_activity(now);
            }
            Some((200, json!({ "locked": st.session.locked })))
        }
        ("POST", "/security/lock") => {
            lock_gate(gate).session.lock_now();
            Some((200, json!({ "locked": true })))
        }
        ("POST", "/security/unlock") => {
            if let Some(denied) = check_host_gate(gate, body) {
                return Some(denied);
            }
            lock_gate(gate).session.unlock(now);
            Some((200, json!({ "locked": false })))
        }
        _ => None,
    }
}

/// Handles security policy, session idle lock, and O13 IT-gated routes.
pub(crate) fn route_protected(
    gate: &Mutex<ItGateState>,
    method: &str,
    path: &str,
    body: &Value,
) -> Option<(u16, Value)> {
    if let Some(ans) = route_security(gate, method, path, body) {
        return Some(ans);
    }
    match (method, path) {
        ("GET", "/update") => Some((200, medbrains_os_update::view::view())),
        ("POST", "/power") => Some(
            check_host_gate(gate, body)
                .unwrap_or_else(|| answer(422, machine::power(field(body, "action")))),
        ),
        ("POST", "/update/action") => {
            let action = field(body, "action");
            if is_severe_update_action(action)
                && let Some(denied) = check_host_gate(gate, body)
            {
                return Some(denied);
            }
            Some(answer(422, updates::run_action(action)))
        }
        ("POST", "/update/settings") => {
            let (addr, win) = (field(body, "address"), field(body, "window"));
            Some(
                check_host_gate(gate, body)
                    .unwrap_or_else(|| answer(422, updates::save_settings(addr, win))),
            )
        }
        _ => None,
    }
}

#[cfg(test)]
#[path = "it_gate_tests.rs"]
mod tests;
