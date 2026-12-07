//! Bounded RAM-only temporary KV store, per-field-TTL temp hash tables, and atomic
//! single-use `take_once` challenges.

mod state;

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use uuid::Uuid;

use state::{EntryValue, KeyKind, StoreState};

const DEFAULT_MAX_ENTRIES: usize = 65_536;
const DEFAULT_MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_KEY_BYTES: usize = 1_024;
const MAX_VALUE_BYTES: usize = 64 * 1024;
const MAX_FIELDS_PER_HASH: usize = 4_096;

/// Thread-safe, tenant-scoped RAM-only temporary store bounded by both key count and bytes.
pub struct TempStore {
    state: Mutex<StoreState>,
}

impl std::fmt::Debug for TempStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TempStore").finish_non_exhaustive()
    }
}

impl Default for TempStore {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_ENTRIES)
    }
}

impl TempStore {
    /// Create a temporary store capped at `max_entries` live keys and 64 MiB.
    #[must_use]
    pub fn new(max_entries: usize) -> Self {
        Self::with_limits(max_entries, DEFAULT_MAX_BYTES, MAX_FIELDS_PER_HASH)
    }

    /// Create a temporary store with explicit entry, byte, and per-hash field ceilings.
    #[must_use]
    pub fn with_limits(max_entries: usize, max_bytes: usize, max_hash_fields: usize) -> Self {
        Self {
            state: Mutex::new(StoreState {
                max_entries: max_entries.max(2),
                max_bytes: max_bytes.max(64),
                max_hash_fields: max_hash_fields.max(1),
                entries: HashMap::new(),
                total_bytes: 0,
            }),
        }
    }

    /// Store `value` under `(tenant_id, key)` until `ttl` elapses (`Duration::ZERO` deletes).
    /// Returns `false` if rejected due to value size or capacity bounds (never wipes live keys).
    pub fn set_ex(&self, tenant_id: Uuid, key: &str, value: Vec<u8>, ttl: Duration) -> bool {
        if key.len() > MAX_KEY_BYTES || value.len() > MAX_VALUE_BYTES {
            return false;
        }
        let (now, mut st) = (Instant::now(), self.lock_state());
        let k = (tenant_id, KeyKind::Bytes, key.to_owned());
        if ttl.is_zero() {
            let _ = st.remove(&k);
            return true;
        }
        st.put(k, now + ttl, EntryValue::Bytes(value), now)
    }

    /// Read a live byte value without removing it.
    #[must_use]
    pub fn get(&self, tenant_id: Uuid, key: &str) -> Option<Vec<u8>> {
        let (now, mut st) = (Instant::now(), self.lock_state());
        let k = (tenant_id, KeyKind::Bytes, key.to_owned());
        if st.entries.get(&k).is_some_and(|e| e.expires_at <= now) {
            let _ = st.remove(&k);
            return None;
        }
        match st.entries.get(&k).map(|e| &e.value) {
            Some(EntryValue::Bytes(b)) => Some(b.clone()),
            _ => None,
        }
    }

    /// Atomically read and remove a live key (single-use `WebAuthn` challenges, OTPs).
    #[must_use]
    pub fn take_once(&self, tenant_id: Uuid, key: &str) -> Option<Vec<u8>> {
        let entry = self
            .lock_state()
            .remove(&(tenant_id, KeyKind::Bytes, key.to_owned()))?;
        if entry.expires_at <= Instant::now() {
            return None;
        }
        match entry.value {
            EntryValue::Bytes(b) => Some(b),
            EntryValue::Hash(_) => None,
        }
    }

    /// Delete a key across `Bytes` and `Hash` namespaces.
    pub fn delete(&self, tenant_id: Uuid, key: &str) -> bool {
        let mut st = self.lock_state();
        let b = st
            .remove(&(tenant_id, KeyKind::Bytes, key.to_owned()))
            .is_some();
        let h = st
            .remove(&(tenant_id, KeyKind::Hash, key.to_owned()))
            .is_some();
        drop(st);
        b || h
    }

    /// Set `field` in a temp hash table with independent monotonic `field_ttl` and `table_ttl`.
    /// Returns `false` if rejected by size, field cap, or capacity (never clears live fields).
    pub fn hset(
        &self,
        tenant_id: Uuid,
        table: &str,
        field: &str,
        value: Vec<u8>,
        field_ttl: Duration,
        table_ttl: Duration,
    ) -> bool {
        let oversized = table.len() > MAX_KEY_BYTES
            || field.len() > MAX_KEY_BYTES
            || value.len() > MAX_VALUE_BYTES;
        if oversized {
            return false;
        }
        if field_ttl.is_zero() || table_ttl.is_zero() {
            let _ = self.hdel(tenant_id, table, field);
            return true;
        }
        let ttls = (field_ttl, table_ttl);
        self.lock_state()
            .hset(tenant_id, table, field, value, ttls, Instant::now())
    }

    /// Read one live `field` from a temporary hash table (pruning if expired).
    #[must_use]
    pub fn hget(&self, tenant_id: Uuid, table: &str, field: &str) -> Option<Vec<u8>> {
        let (now, mut st) = (Instant::now(), self.lock_state());
        let fields = st.live_hash_mut(tenant_id, table, now)?;
        if fields.get(field).is_some_and(|v| v.expires_at <= now) {
            fields.remove(field);
            return None;
        }
        fields.get(field).map(|v| v.value.clone())
    }

    /// Delete one `field` from a temp hash table, returning `true` only if it was still live.
    pub fn hdel(&self, tenant_id: Uuid, table: &str, field: &str) -> bool {
        let (now, mut st) = (Instant::now(), self.lock_state());
        let Some(fields) = st.live_hash_mut(tenant_id, table, now) else {
            return false;
        };
        let removed = fields.remove(field);
        let live = removed.as_ref().is_some_and(|v| v.expires_at > now);
        if let Some(old) = removed {
            st.total_bytes = st.total_bytes.saturating_sub(field.len() + old.value.len());
        }
        drop(st);
        live
    }

    /// Read all live fields from a temporary hash table.
    #[must_use]
    pub fn hgetall(&self, tenant_id: Uuid, table: &str) -> HashMap<String, Vec<u8>> {
        let (now, mut st) = (Instant::now(), self.lock_state());
        let Some(fields) = st.live_hash_mut(tenant_id, table, now) else {
            return HashMap::new();
        };
        fields.retain(|_, v| v.expires_at > now);
        fields
            .iter()
            .map(|(fk, fv)| (fk.clone(), fv.value.clone()))
            .collect()
    }

    /// Acquire the internal mutex, recovering cleanly from poison.
    fn lock_state(&self) -> MutexGuard<'_, StoreState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use std::thread;
    use std::time::Duration;
    use uuid::Uuid;

    use super::TempStore;

    #[test]
    fn enforces_tenant_isolation_types_expiry_and_bounds_without_clearing_live_state() {
        let store = TempStore::with_limits(2, 1024, 2);
        let (t1, t2, ttl) = (
            Uuid::from_u128(1),
            Uuid::from_u128(2),
            Duration::from_secs(60),
        );
        let short = Duration::from_millis(15);
        assert!(store.set_ex(t1, "shared", b"val".to_vec(), ttl));
        assert!(store.hset(t1, "shared", "f1", b"a".to_vec(), short, ttl));
        assert_eq!(store.get(t1, "shared"), Some(b"val".to_vec()));
        assert_eq!(store.get(t2, "shared"), None);
        assert!(!store.set_ex(t2, "overflow", b"x".to_vec(), ttl));
        assert_eq!(store.get(t1, "shared"), Some(b"val".to_vec()));
        assert!(store.set_ex(t1, "shared", b"v2".to_vec(), ttl));
        assert!(store.hset(t1, "shared", "f2", b"b".to_vec(), ttl, ttl));
        assert!(!store.hset(t1, "shared", "f3", b"c".to_vec(), ttl, ttl));
        thread::sleep(Duration::from_millis(25));
        assert!(!store.hdel(t1, "shared", "f1"));
        assert_eq!(store.hget(t1, "shared", "f2"), Some(b"b".to_vec()));
        assert_eq!(store.hgetall(t1, "shared").len(), 1);
        assert_eq!(store.take_once(t1, "shared"), Some(b"v2".to_vec()));
        assert_eq!(store.take_once(t1, "shared"), None);
        assert!(store.delete(t1, "shared"));
        assert!(!store.set_ex(t1, "huge", vec![0u8; 70_000], ttl));
        assert!(!store.set_ex(t1, &"k".repeat(2_000), b"v".to_vec(), ttl));
    }
}
