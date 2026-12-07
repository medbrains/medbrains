//! Non-invertible, RAM-only, session-bound ephemeral entity handles.
//!
//! Issues pure 192-bit OS CSPRNG tokens (`tmp_<kind>_<32_url_safe_chars>`) with
//! zero mathematical relationship to the underlying PostgreSQL UUID. Once a
//! handle's monotonic TTL elapses or its session is revoked on logout, the token
//! becomes information-theoretically useless and cannot be reconstructed.

use std::time::Duration;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use uuid::Uuid;

use crate::{FastDbError, TempStore};

const TOKEN_RANDOM_BYTES: usize = 24;
const MAX_KIND_LEN: usize = 32;

/// RAM-only issuer/resolver for session-bound non-invertible handles backed by [`TempStore`].
#[derive(Debug)]
pub struct EphemeralHandleStore<'a> {
    temp: &'a TempStore,
}

impl<'a> EphemeralHandleStore<'a> {
    /// Wrap a [`TempStore`] for issuing and resolving ephemeral session handles.
    #[must_use]
    pub const fn new(temp: &'a TempStore) -> Self {
        Self { temp }
    }

    /// Issue a pure 192-bit CSPRNG handle (`tmp_<kind>_<token>`) bound to `(tenant_id, session_id)`.
    ///
    /// # Errors
    /// Returns [`FastDbError::InvalidKey`] if `tenant_id`/`session_id` is nil, `kind` is invalid,
    /// or TTL is zero; returns [`FastDbError::Storage`] if OS CSPRNG fails or `TempStore` is full.
    pub fn issue(
        &self,
        tenant_id: Uuid,
        session_id: Uuid,
        kind: &str,
        internal_id: Uuid,
        handle_ttl: Duration,
        session_ttl: Duration,
    ) -> Result<String, FastDbError> {
        if tenant_id.is_nil() || session_id.is_nil() {
            return Err(FastDbError::InvalidKey(
                "tenant_id and session_id must be non-nil",
            ));
        }
        if handle_ttl.is_zero() || session_ttl.is_zero() {
            return Err(FastDbError::InvalidKey(
                "handle and session TTL must be > 0",
            ));
        }
        validate_kind(kind)?;
        let mut raw = [0u8; TOKEN_RANDOM_BYTES];
        getrandom::fill(&mut raw).map_err(|e| FastDbError::Storage(e.to_string()))?;
        let handle = format!("tmp_{kind}_{}", URL_SAFE_NO_PAD.encode(raw));
        let payload = encode_payload(kind, internal_id);
        let table = session_table_key(session_id);
        if !self.temp.hset(
            tenant_id,
            &table,
            &handle,
            payload,
            handle_ttl,
            session_ttl.max(handle_ttl),
        ) {
            return Err(FastDbError::Storage(
                "temporary store capacity exceeded".to_owned(),
            ));
        }
        Ok(handle)
    }

    /// Resolve a handle strictly for the matching `(tenant_id, session_id, expected_kind)`.
    #[must_use]
    pub fn resolve(
        &self,
        tenant_id: Uuid,
        session_id: Uuid,
        expected_kind: &str,
        handle: &str,
    ) -> Option<Uuid> {
        let bytes = self
            .temp
            .hget(tenant_id, &session_table_key(session_id), handle.trim())?;
        let (stored_kind, id) = decode_payload(&bytes)?;
        (stored_kind == expected_kind).then_some(id)
    }

    /// Invalidate a single ephemeral handle immediately.
    pub fn revoke_handle(&self, tenant_id: Uuid, session_id: Uuid, handle: &str) -> bool {
        self.temp
            .hdel(tenant_id, &session_table_key(session_id), handle.trim())
    }

    /// Invalidate every ephemeral handle issued during `session_id` in `O(handles in session)`
    /// (bounded by the per-hash field cap; call on logout).
    pub fn revoke_session(&self, tenant_id: Uuid, session_id: Uuid) -> bool {
        self.temp.delete(tenant_id, &session_table_key(session_id))
    }
}

/// Namespace key for a session's ephemeral-handle temp hash table.
fn session_table_key(session_id: Uuid) -> String {
    format!("eph:{session_id}")
}

/// Ensure entity kind prefix is a short lowercase ASCII identifier (e.g. `pat`, `enc`, `inv`).
fn validate_kind(kind: &str) -> Result<(), FastDbError> {
    if kind.is_empty()
        || kind.len() > MAX_KIND_LEN
        || !kind
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
    {
        return Err(FastDbError::InvalidKey(
            "entity kind must be lowercase ASCII/digits",
        ));
    }
    Ok(())
}

/// Pack `[kind_len(1) || kind || uuid(16)]`.
fn encode_payload(kind: &str, id: Uuid) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + kind.len() + 16);
    out.push(u8::try_from(kind.len()).unwrap_or(0));
    out.extend_from_slice(kind.as_bytes());
    out.extend_from_slice(id.as_bytes());
    out
}

/// Unpack exact `[kind_len(1) || kind || uuid(16)]`, rejecting truncated or trailing bytes.
fn decode_payload(raw: &[u8]) -> Option<(&str, Uuid)> {
    let kind_len = usize::from(*raw.first()?);
    let kind_end = 1usize.checked_add(kind_len)?;
    let total = kind_end.checked_add(16)?;
    if raw.len() != total {
        return None;
    }
    let kind = std::str::from_utf8(raw.get(1..kind_end)?).ok()?;
    let uuid_bytes: [u8; 16] = raw.get(kind_end..total)?.try_into().ok()?;
    Some((kind, Uuid::from_bytes(uuid_bytes)))
}

#[cfg(test)]
mod tests {
    use std::time::Duration;
    use uuid::Uuid;

    use crate::{FastDbError, TempStore};

    use super::EphemeralHandleStore;

    /// Verifies CSPRNG uniqueness, tenant/session/kind isolation, expiry, revocation, and caps.
    #[test]
    fn non_invertible_handles_are_random_session_bound_and_expire() -> Result<(), FastDbError> {
        let temp = TempStore::new(64);
        let handles = EphemeralHandleStore::new(&temp);
        let (t1, t2) = (Uuid::from_u128(1), Uuid::from_u128(2));
        let (s1, s2) = (Uuid::from_u128(10), Uuid::from_u128(20));
        let pat = Uuid::from_u128(999);
        let (ht, st) = (Duration::from_secs(60), Duration::from_secs(300));
        let h1 = handles.issue(t1, s1, "pat", pat, ht, st)?;
        let h2 = handles.issue(t1, s1, "pat", pat, ht, st)?;
        assert!(h1.starts_with("tmp_pat_") && h1 != h2);
        assert_eq!(handles.resolve(t1, s1, "pat", &h1), Some(pat));
        assert_eq!(handles.resolve(t1, s2, "pat", &h1), None);
        assert_eq!(handles.resolve(t2, s1, "pat", &h1), None);
        assert_eq!(handles.resolve(t1, s1, "enc", &h1), None);

        // Zero TTL, invalid kind, and nil tenant/session are rejected fail-closed.
        assert!(
            handles
                .issue(t1, s1, "pat", pat, Duration::ZERO, st)
                .is_err()
        );
        assert!(handles.issue(t1, s1, "BAD!", pat, ht, st).is_err());
        assert!(handles.issue(Uuid::nil(), s1, "pat", pat, ht, st).is_err());
        assert!(handles.issue(t1, Uuid::nil(), "pat", pat, ht, st).is_err());

        // Real monotonic expiry renders token permanently useless.
        let short = handles.issue(t1, s1, "pat", pat, Duration::from_millis(15), st)?;
        std::thread::sleep(Duration::from_millis(25));
        assert_eq!(handles.resolve(t1, s1, "pat", &short), None);

        assert!(handles.revoke_handle(t1, s1, &h2));
        assert_eq!(handles.resolve(t1, s1, "pat", &h2), None);
        assert!(handles.revoke_session(t1, s1));
        assert_eq!(handles.resolve(t1, s1, "pat", &h1), None);

        // Full TempStore surfaces capacity error instead of returning an unstored handle.
        let tiny = TempStore::with_limits(2, 64 * 1024, 1);
        let tiny_h = EphemeralHandleStore::new(&tiny);
        let _ = tiny_h.issue(t1, s1, "pat", pat, ht, st)?;
        assert!(matches!(
            tiny_h.issue(t1, s1, "pat", pat, ht, st),
            Err(FastDbError::Storage(_))
        ));
        Ok(())
    }
}
