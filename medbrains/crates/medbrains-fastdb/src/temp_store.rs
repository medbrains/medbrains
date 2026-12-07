//! Bounded RAM-only temporary KV store, per-field-TTL temp hash tables, atomic
//! single-use `take_once` challenges, counters, and lease locks.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use uuid::Uuid;

const DEFAULT_MAX_ENTRIES: usize = 65_536;
const MAX_FIELDS_PER_HASH: usize = 4_096;

struct FieldEntry {
    expires_at: Instant,
    value: Vec<u8>,
}

enum EntryValue {
    Bytes(Vec<u8>),
    Hash(HashMap<String, FieldEntry>),
    Counter(u64),
}

struct Entry {
    expires_at: Instant,
    value: EntryValue,
}

/// Thread-safe, tenant-scoped RAM-only temporary store for ephemeral hospital state.
pub struct TempStore {
    max_entries: usize,
    entries: Mutex<HashMap<(Uuid, String), Entry>>,
}

impl std::fmt::Debug for TempStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TempStore")
            .field("max_entries", &self.max_entries)
            .finish_non_exhaustive()
    }
}

impl Default for TempStore {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_ENTRIES)
    }
}

impl TempStore {
    /// Create a temporary store capped at `max_entries` live keys (minimum 16).
    #[must_use]
    pub fn new(max_entries: usize) -> Self {
        Self {
            max_entries: max_entries.max(16),
            entries: Mutex::new(HashMap::new()),
        }
    }

    /// Store `value` under `(tenant_id, key)` until `ttl` elapses (`Duration::ZERO` deletes).
    pub fn set_ex(&self, tenant_id: Uuid, key: &str, value: Vec<u8>, ttl: Duration) {
        let now = Instant::now();
        let mut map = self.lock_map();
        let k = (tenant_id, key.to_owned());
        if ttl.is_zero() {
            map.remove(&k);
            return;
        }
        evict_if_full(&mut map, self.max_entries, now);
        map.insert(
            k,
            Entry {
                expires_at: now + ttl,
                value: EntryValue::Bytes(value),
            },
        );
        drop(map);
    }

    /// Read a live byte value without removing it.
    #[must_use]
    pub fn get(&self, tenant_id: Uuid, key: &str) -> Option<Vec<u8>> {
        let mut map = self.lock_map();
        match live_entry(&mut map, tenant_id, key, Instant::now()).map(|e| &e.value) {
            Some(EntryValue::Bytes(b)) => Some(b.clone()),
            _ => None,
        }
    }

    /// Atomically read and remove a live key (single-use WebAuthn challenges, OTPs).
    #[must_use]
    pub fn take_once(&self, tenant_id: Uuid, key: &str) -> Option<Vec<u8>> {
        let entry = self.lock_map().remove(&(tenant_id, key.to_owned()))?;
        if entry.expires_at <= Instant::now() {
            return None;
        }
        match entry.value {
            EntryValue::Bytes(b) => Some(b),
            _ => None,
        }
    }

    /// Delete any key (bytes, entire temp hash table, counter, or lock).
    pub fn delete(&self, tenant_id: Uuid, key: &str) -> bool {
        self.lock_map()
            .remove(&(tenant_id, key.to_owned()))
            .is_some()
    }

    /// Set `field` in a temp hash table with its own monotonic `field_ttl` and outer `table_ttl`.
    pub fn hset(
        &self,
        tenant_id: Uuid,
        table: &str,
        field: &str,
        value: Vec<u8>,
        field_ttl: Duration,
        table_ttl: Duration,
    ) {
        if field_ttl.is_zero() || table_ttl.is_zero() {
            let _ = self.hdel(tenant_id, table, field);
            return;
        }
        let now = Instant::now();
        let mut map = self.lock_map();
        evict_if_full(&mut map, self.max_entries, now);
        let k = (tenant_id, table.to_owned());
        if map.get(&k).is_some_and(|e| e.expires_at <= now) {
            map.remove(&k);
        }
        let entry = map.entry(k).or_insert_with(|| Entry {
            expires_at: now + table_ttl,
            value: EntryValue::Hash(HashMap::new()),
        });
        entry.expires_at = entry.expires_at.max(now + table_ttl);
        let f_entry = FieldEntry {
            expires_at: now + field_ttl,
            value,
        };
        if let EntryValue::Hash(fields) = &mut entry.value {
            if fields.len() >= MAX_FIELDS_PER_HASH {
                fields.retain(|_, v| v.expires_at > now);
            }
            if fields.len() >= MAX_FIELDS_PER_HASH {
                fields.clear();
            }
            fields.insert(field.to_owned(), f_entry);
        } else {
            entry.value = EntryValue::Hash(HashMap::from([(field.to_owned(), f_entry)]));
        }
        drop(map);
    }

    /// Read one live `field` from a temporary hash table (pruning if expired).
    #[must_use]
    pub fn hget(&self, tenant_id: Uuid, table: &str, field: &str) -> Option<Vec<u8>> {
        let now = Instant::now();
        let mut map = self.lock_map();
        let fields = live_hash_mut(&mut map, tenant_id, table, now)?;
        if fields.get(field).is_some_and(|v| v.expires_at <= now) {
            fields.remove(field);
            return None;
        }
        let val = fields.get(field).map(|v| v.value.clone());
        drop(map);
        val
    }

    /// Delete one `field` from a temporary hash table.
    pub fn hdel(&self, tenant_id: Uuid, table: &str, field: &str) -> bool {
        let mut map = self.lock_map();
        let removed = live_hash_mut(&mut map, tenant_id, table, Instant::now())
            .is_some_and(|fields| fields.remove(field).is_some());
        drop(map);
        removed
    }

    /// Read all live fields from a temporary hash table.
    #[must_use]
    pub fn hgetall(&self, tenant_id: Uuid, table: &str) -> HashMap<String, Vec<u8>> {
        let now = Instant::now();
        let mut map = self.lock_map();
        let Some(fields) = live_hash_mut(&mut map, tenant_id, table, now) else {
            return HashMap::new();
        };
        fields.retain(|_, v| v.expires_at > now);
        let out = fields
            .iter()
            .map(|(fk, fv)| (fk.clone(), fv.value.clone()))
            .collect();
        drop(map);
        out
    }

    /// Atomically increment a fixed-window counter, returning the new count.
    #[must_use]
    pub fn incr_with_ttl(&self, tenant_id: Uuid, key: &str, window: Duration) -> u64 {
        if window.is_zero() {
            return 0;
        }
        let now = Instant::now();
        let mut map = self.lock_map();
        evict_if_full(&mut map, self.max_entries, now);
        let k = (tenant_id, key.to_owned());
        if let Some(entry) = map.get_mut(&k)
            && entry.expires_at > now
            && let EntryValue::Counter(n) = &mut entry.value
        {
            *n = n.saturating_add(1);
            return *n;
        }
        map.insert(
            k,
            Entry {
                expires_at: now + window,
                value: EntryValue::Counter(1),
            },
        );
        1
    }

    /// Acquire a tenant-scoped lease lock when absent or expired.
    #[must_use]
    pub fn try_lock(&self, tenant_id: Uuid, key: &str, owner: &str, ttl: Duration) -> bool {
        if ttl.is_zero() {
            return false;
        }
        let now = Instant::now();
        let mut map = self.lock_map();
        evict_if_full(&mut map, self.max_entries, now);
        let k = (tenant_id, key.to_owned());
        if map.get(&k).is_some_and(|e| e.expires_at > now) {
            return false;
        }
        map.insert(
            k,
            Entry {
                expires_at: now + ttl,
                value: EntryValue::Bytes(owner.as_bytes().to_vec()),
            },
        );
        true
    }

    /// Release a lease lock only when still held by `owner`.
    pub fn unlock(&self, tenant_id: Uuid, key: &str, owner: &str) -> bool {
        let mut map = self.lock_map();
        let k = (tenant_id, key.to_owned());
        let is_holder = matches!(
            map.get(&k).map(|e| &e.value),
            Some(EntryValue::Bytes(b)) if b.as_slice() == owner.as_bytes()
        );
        if is_holder {
            map.remove(&k);
        }
        drop(map);
        is_holder
    }

    /// Acquire the internal mutex, recovering cleanly from poison.
    fn lock_map(&self) -> MutexGuard<'_, HashMap<(Uuid, String), Entry>> {
        self.entries.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Return a live mutable temp hash table, purging it if expired.
fn live_hash_mut<'a>(
    map: &'a mut HashMap<(Uuid, String), Entry>,
    tenant_id: Uuid,
    table: &str,
    now: Instant,
) -> Option<&'a mut HashMap<String, FieldEntry>> {
    let k = (tenant_id, table.to_owned());
    if map.get(&k).is_some_and(|e| e.expires_at <= now) {
        map.remove(&k);
        return None;
    }
    match map.get_mut(&k).map(|e| &mut e.value) {
        Some(EntryValue::Hash(fields)) => Some(fields),
        _ => None,
    }
}

/// Return a live entry, purging it if expired.
fn live_entry<'a>(
    map: &'a mut HashMap<(Uuid, String), Entry>,
    tenant_id: Uuid,
    key: &str,
    now: Instant,
) -> Option<&'a Entry> {
    let k = (tenant_id, key.to_owned());
    if map.get(&k).is_some_and(|e| e.expires_at <= now) {
        map.remove(&k);
        return None;
    }
    map.get(&k)
}

/// Purge expired entries when full; if still full, clear to cap RAM.
fn evict_if_full(map: &mut HashMap<(Uuid, String), Entry>, max_entries: usize, now: Instant) {
    if map.len() < max_entries {
        return;
    }
    map.retain(|_, e| e.expires_at > now);
    if map.len() >= max_entries {
        map.clear();
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;
    use uuid::Uuid;

    use super::TempStore;

    #[test]
    fn take_once_hash_counter_and_locks_enforce_tenant_and_ttl() {
        let store = TempStore::new(64);
        let (t1, t2) = (Uuid::from_u128(1), Uuid::from_u128(2));
        let ttl = Duration::from_secs(60);
        store.set_ex(t1, "chal:1", b"nonce".to_vec(), ttl);
        assert_eq!(store.get(t2, "chal:1"), None);
        assert_eq!(store.take_once(t1, "chal:1"), Some(b"nonce".to_vec()));
        assert_eq!(store.take_once(t1, "chal:1"), None);
        store.hset(t1, "bed:w1", "B1", b"occupied".to_vec(), ttl, ttl);
        store.hset(t1, "bed:w1", "B2", b"clean".to_vec(), ttl, ttl);
        assert_eq!(store.hget(t1, "bed:w1", "B1"), Some(b"occupied".to_vec()));
        assert_eq!(store.hgetall(t1, "bed:w1").len(), 2);
        assert!(store.hdel(t1, "bed:w1", "B2"));
        assert!(store.hgetall(t2, "bed:w1").is_empty());
        assert_eq!(store.incr_with_ttl(t1, "rl:ip", ttl), 1);
        assert_eq!(store.incr_with_ttl(t1, "rl:ip", ttl), 2);
        assert!(store.try_lock(t1, "merge:p1", "a", ttl));
        assert!(!store.try_lock(t1, "merge:p1", "b", ttl));
        assert!(!store.unlock(t1, "merge:p1", "b"));
        assert!(store.unlock(t1, "merge:p1", "a"));
        assert!(store.delete(t1, "rl:ip"));
    }
}
