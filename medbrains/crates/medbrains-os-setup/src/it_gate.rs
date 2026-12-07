//! HIPAA/NABH idle screen lock (`O4`/`H18`) and Plan O13 IT gate for severe OS actions.
//! Guards `/security/unlock`, `/security/it-pin` rotation, and destructive ops (`/power`,
//! `/update/action` `apply`/`go-back`, `/update/settings`) with Argon2id + exponential lockout
//! (`30s..=300s`). Lock state persists across restarts via `LOCK_MARKER_FILE`.

use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use serde_json::{Value, json};

use crate::{answer, field, machine, updates};

const IDLE_LOCK_FILE: &str = "/var/lib/medbrains-settings/idle-lock-seconds";
const IT_PIN_HASH_FILE: &str = "/var/lib/medbrains-settings/it-action-pin.hash";
const LOCK_MARKER_FILE: &str = "/run/medbrains-console/screen-locked";
const DEFAULT_IDLE_LOCK_SECS: u64 = 300;
const MIN_IDLE_LOCK_SECS: u64 = 60;
const MAX_IDLE_LOCK_SECS: u64 = 900;
const MIN_CREDENTIAL_LEN: usize = 8;

/// Parses idle lock timeout (`60..=900s`); absent=`300s`, corrupt fails closed to `60s`.
#[must_use]
fn parse_idle_lock_secs(raw: Option<&str>) -> u64 {
    let Some(t) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return DEFAULT_IDLE_LOCK_SECS;
    };
    t.parse::<u64>().map_or(MIN_IDLE_LOCK_SECS, |s| {
        s.clamp(MIN_IDLE_LOCK_SECS, MAX_IDLE_LOCK_SECS)
    })
}
/// Loads bounded idle lock timeout; non-`NotFound` I/O errors fail closed to `60s`.
#[must_use]
fn load_idle_lock_secs(path: &Path) -> u64 {
    match fs::read_to_string(path) {
        Ok(text) => parse_idle_lock_secs(Some(&text)),
        Err(e) if e.kind() == ErrorKind::NotFound => DEFAULT_IDLE_LOCK_SECS,
        Err(_) => MIN_IDLE_LOCK_SECS,
    }
}
/// True when `path` exists or fails `metadata` with a non-`NotFound` error (fail closed).
fn file_present_or_err(path: &Path) -> bool {
    !matches!(fs::metadata(path), Err(e) if e.kind() == ErrorKind::NotFound)
}
/// Reason a severe OS action was denied by the Plan O13 IT gate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GateDenial {
    AuthRequired,
    InvalidCredential,
    LockedOut(u64),
    CredentialUnreadable,
}
impl GateDenial {
    /// Converts a denial into `(HTTP status, JSON body)` for the setup socket.
    #[must_use]
    fn response(self) -> (u16, Value) {
        let (code, msg) = match self {
            Self::AuthRequired => ("it_auth_required", "IT sign-in required."),
            Self::InvalidCredential => ("it_auth_invalid", "IT credential mismatch."),
            Self::CredentialUnreadable => ("it_auth_unavailable", "IT credential unreadable."),
            Self::LockedOut(s) => {
                let b =
                    json!({ "code": "it_auth_locked", "retry_after_secs": s, "error": "Locked." });
                return (429, b);
            }
        };
        (403, json!({ "code": code, "error": msg }))
    }
}
/// Brute-force lockout and workstation idle-lock state for the Plan O13 IT gate.
#[derive(Debug)]
pub(crate) struct ItGateState {
    failed_attempts: u32,
    lockout_until: Option<Instant>,
    last_activity: Instant,
    locked: bool,
}
impl Default for ItGateState {
    fn default() -> Self {
        Self::from_marker(Path::new(LOCK_MARKER_FILE), Instant::now())
    }
}
impl ItGateState {
    /// Initializes from `marker`: present or unreadable marker starts locked (fail closed).
    #[must_use]
    fn from_marker(marker: &Path, now: Instant) -> Self {
        Self {
            failed_attempts: 0,
            lockout_until: None,
            last_activity: now,
            locked: file_present_or_err(marker),
        }
    }
    /// Locks once inactivity at `now` reaches `timeout`.
    fn tick(&mut self, now: Instant, timeout: Duration) -> bool {
        if !self.locked && now.saturating_duration_since(self.last_activity) >= timeout {
            self.locked = true;
        }
        self.locked
    }
    /// Verifies `secret` against PHC Argon2id `hash_text` with exponential lockout (`30s..=300s`).
    fn verify_with_hash(
        &mut self,
        hash_text: &str,
        secret: Option<&str>,
        now: Instant,
    ) -> Result<(), GateDenial> {
        if let Some(until) = self.lockout_until
            && now < until
        {
            return Err(GateDenial::LockedOut(
                until.saturating_duration_since(now).as_secs().max(1),
            ));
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
            (self.failed_attempts, self.lockout_until) = (0, None);
            return Ok(());
        }
        self.failed_attempts = self.failed_attempts.saturating_add(1);
        if let Some(shift) = self.failed_attempts.checked_sub(3) {
            let secs = 30u64.saturating_mul(1u64 << shift.min(4)).min(300);
            self.lockout_until = Some(now + Duration::from_secs(secs));
        }
        Err(GateDenial::InvalidCredential)
    }
    /// Checks `pin`: `req` fails closed on `NotFound` (always true for unlock/rotation).
    fn authorize_from_file(
        &mut self,
        pin: &Path,
        secret: Option<&str>,
        now: Instant,
        req: bool,
    ) -> Result<(), GateDenial> {
        match fs::read_to_string(pin) {
            Ok(h) => self.verify_with_hash(&h, secret, now),
            Err(e) if e.kind() == ErrorKind::NotFound && !req => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Err(GateDenial::AuthRequired),
            Err(_) => Err(GateDenial::CredentialUnreadable),
        }
    }
}
/// Checks `pin` for a severe request, returning a denial response if blocked.
fn check_gate(
    gate: &Mutex<ItGateState>,
    pin: &Path,
    body: &Value,
    now: Instant,
    req: bool,
) -> Option<(u16, Value)> {
    let secret = body.get("it_credential").and_then(Value::as_str);
    gate.lock()
        .unwrap_or_else(PoisonError::into_inner)
        .authorize_from_file(pin, secret, now, req)
        .err()
        .map(GateDenial::response)
}
/// Enrols or rotates the Argon2id IT credential at `pin` (mode `0600`); rotation requires current credential.
fn enrol_it_pin(gate: &Mutex<ItGateState>, pin: &Path, body: &Value, now: Instant) -> (u16, Value) {
    if file_present_or_err(pin)
        && let Some(denied) = check_gate(gate, pin, body, now, true)
    {
        return denied;
    }
    let cred = field(body, "new_credential");
    if cred.trim().len() < MIN_CREDENTIAL_LEN {
        return (422, json!({ "error": "Credential must be >= 8 chars." }));
    }
    let res = Argon2::default()
        .hash_password(cred.as_bytes())
        .map_err(|e| e.to_string())
        .and_then(|h| {
            let p = pin.to_str().ok_or_else(|| "Invalid path.".to_owned())?;
            machine::write_atomically(p, format!("{h}\n").as_bytes(), 0o600)
        });
    answer(500, res)
}
/// Handles workstation idle-lock and IT-PIN endpoints with `(idle, pin, marker)` paths for testing.
fn route_security_with(
    gate: &Mutex<ItGateState>,
    method: &str,
    path: &str,
    body: &Value,
    (idle, pin, marker): (&Path, &Path, &Path),
    now: Instant,
) -> Option<(u16, Value)> {
    let lock = || gate.lock().unwrap_or_else(PoisonError::into_inner);
    let save = |on| {
        drop(if on {
            fs::write(marker, b"1\n")
        } else {
            fs::remove_file(marker)
        });
    };
    let enrolled = file_present_or_err(pin);
    match (method, path) {
        ("POST", "/security/it-pin") => Some(enrol_it_pin(gate, pin, body, now)),
        ("GET", "/security/policy") => {
            let (secs, mut st) = (load_idle_lock_secs(idle), lock());
            if enrolled && st.tick(now, Duration::from_secs(secs)) {
                save(true);
            }
            let out = json!({ "idle_lock_seconds": secs, "it_gate_enrolled": enrolled, "locked": st.locked });
            Some((200, out))
        }
        ("POST", "/security/activity") => {
            let (limit, mut st) = (Duration::from_secs(load_idle_lock_secs(idle)), lock());
            if enrolled && st.tick(now, limit) {
                save(true);
            } else if !st.locked {
                st.last_activity = now;
            }
            Some((200, json!({ "locked": st.locked })))
        }
        ("POST", "/security/lock") if !enrolled => Some(GateDenial::AuthRequired.response()),
        ("POST", "/security/lock") => {
            lock().locked = true;
            save(true);
            Some((200, json!({ "locked": true })))
        }
        ("POST", "/security/unlock") => {
            if let Some(denied) = check_gate(gate, pin, body, now, true) {
                return Some(denied);
            }
            let mut st = lock();
            (st.locked, st.last_activity) = (false, now);
            drop(st);
            save(false);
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
    let pin = Path::new(IT_PIN_HASH_FILE);
    let paths = (Path::new(IDLE_LOCK_FILE), pin, Path::new(LOCK_MARKER_FILE));
    let now = Instant::now();
    if let Some(ans) = route_security_with(gate, method, path, body, paths, now) {
        return Some(ans);
    }
    let denied = || check_gate(gate, pin, body, now, false);
    match (method, path) {
        ("GET", "/update") => Some((200, medbrains_os_update::view::view())),
        ("POST", "/power") => {
            Some(denied().unwrap_or_else(|| answer(422, machine::power(field(body, "action")))))
        }
        ("POST", "/update/action") => {
            let a = field(body, "action");
            let d = matches!(a, "apply" | "go-back").then(denied).flatten();
            Some(d.unwrap_or_else(|| answer(422, updates::run_action(a))))
        }
        ("POST", "/update/settings") => {
            let (addr, win) = (field(body, "address"), field(body, "window"));
            Some(denied().unwrap_or_else(|| answer(422, updates::save_settings(addr, win))))
        }
        _ => None,
    }
}

#[cfg(test)]
#[path = "it_gate_tests.rs"]
mod tests;
