//! Bounded in-process TTL cache for hot tenant metadata & catalogs + `LISTEN/NOTIFY` invalidation.
//!
//! Keeps repeated per-request reads (tenant timezone, brick flags, formulary metadata)
//! under `<1 ms` in RAM without unbounded heap growth, while allowing any replica to
//! invalidate entries across the fleet via `pg_notify('medbrains_cache_invalidate', ...)`.

use std::collections::HashMap;
use std::hash::Hash;
use std::sync::{PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};
use std::time::{Duration, Instant};

use sqlx::postgres::PgListener;
use sqlx::{PgPool, Postgres, Transaction};

/// Postgres `LISTEN`/`NOTIFY` channel carrying `<kind>:<tenant_id>` cache invalidations.
pub const CACHE_INVALIDATE_CHANNEL: &str = "medbrains_cache_invalidate";

#[derive(Debug, Clone)]
struct CacheEntry<V> {
    value: V,
    inserted_at: Instant,
}

#[derive(Debug)]
struct CacheState<K, V> {
    map: HashMap<K, CacheEntry<V>>,
    next_gen: u64,
    floor_gen: u64,
    key_gens: HashMap<K, u64>,
}

/// Bounded-capacity TTL cache safe for concurrent reads across Axum worker threads.
///
/// For cache-aside DB loads, capture [`Self::generation`] before querying and write via
/// [`Self::insert_if_current`] so an intervening [`Self::invalidate`] rejects stale values.
#[derive(Debug)]
pub struct BoundedTtlCache<K, V> {
    max_entries: usize,
    ttl: Duration,
    inner: RwLock<CacheState<K, V>>,
}

impl<K, V> BoundedTtlCache<K, V>
where
    K: Eq + Hash + Clone,
    V: Clone,
{
    /// Creates an empty bounded cache holding at most `max_entries` items for `ttl`.
    #[must_use]
    pub fn new(max_entries: usize, ttl: Duration) -> Self {
        Self {
            max_entries: max_entries.max(1),
            ttl,
            inner: RwLock::new(CacheState {
                map: HashMap::new(),
                next_gen: 0,
                floor_gen: 0,
                key_gens: HashMap::new(),
            }),
        }
    }

    /// Acquires the read lock, recovering cleanly if a prior holder panicked.
    fn read_state(&self) -> RwLockReadGuard<'_, CacheState<K, V>> {
        self.inner.read().unwrap_or_else(PoisonError::into_inner)
    }

    /// Acquires the write lock, recovering cleanly if a prior holder panicked.
    fn write_state(&self) -> RwLockWriteGuard<'_, CacheState<K, V>> {
        self.inner.write().unwrap_or_else(PoisonError::into_inner)
    }

    /// Computes `key`'s active invalidation generation while holding the state lock.
    fn current_gen(state: &CacheState<K, V>, key: &K) -> u64 {
        state
            .key_gens
            .get(key)
            .copied()
            .unwrap_or(state.floor_gen)
            .max(state.floor_gen)
    }

    /// Returns a cloned cached value when present and unexpired.
    #[must_use]
    pub fn get(&self, key: &K) -> Option<V> {
        let state = self.read_state();
        let val = state
            .map
            .get(key)
            .filter(|entry| entry.inserted_at.elapsed() <= self.ttl)
            .map(|entry| entry.value.clone());
        drop(state);
        val
    }

    /// Returns `key`'s current invalidation generation to guard a cache-aside DB load.
    #[must_use]
    pub fn generation(&self, key: &K) -> u64 {
        let state = self.read_state();
        let generation = Self::current_gen(&state, key);
        drop(state);
        generation
    }

    /// Inserts or refreshes `key`, evicting expired or oldest-inserted entries when full.
    pub fn insert(&self, key: K, value: V) {
        let mut state = self.write_state();
        self.insert_into(&mut state.map, key, value);
    }

    /// Inserts `value` only if `key` was not invalidated or cleared since `expected_generation`.
    pub fn insert_if_current(&self, key: K, value: V, expected_generation: u64) -> bool {
        let mut state = self.write_state();
        if Self::current_gen(&state, &key) != expected_generation {
            return false;
        }
        self.insert_into(&mut state.map, key, value);
        true
    }

    /// Inserts into `map` while enforcing TTL and capacity bounds.
    fn insert_into(&self, map: &mut HashMap<K, CacheEntry<V>>, key: K, value: V) {
        let now = Instant::now();
        if map.len() >= self.max_entries && !map.contains_key(&key) {
            map.retain(|_, entry| now.duration_since(entry.inserted_at) <= self.ttl);
            if map.len() >= self.max_entries
                && let Some(oldest) = map
                    .iter()
                    .min_by_key(|(_, entry)| entry.inserted_at)
                    .map(|(k, _)| k.clone())
            {
                map.remove(&oldest);
            }
        }
        map.insert(
            key,
            CacheEntry {
                value,
                inserted_at: now,
            },
        );
    }

    /// Removes one key immediately and bumps its generation to reject stale in-flight loads.
    pub fn invalidate(&self, key: &K) {
        let mut state = self.write_state();
        state.map.remove(key);
        let next_gen = state.next_gen.saturating_add(1);
        state.next_gen = next_gen;
        if state.key_gens.len() >= self.max_entries && !state.key_gens.contains_key(key) {
            state.key_gens.clear();
            state.floor_gen = next_gen;
        } else {
            state.key_gens.insert(key.clone(), next_gen);
        }
    }

    /// Clears all entries and advances the generation floor to reject all in-flight loads.
    pub fn clear(&self) {
        let mut state = self.write_state();
        state.map.clear();
        state.key_gens.clear();
        let next_gen = state.next_gen.saturating_add(1);
        state.next_gen = next_gen;
        state.floor_gen = next_gen;
    }

    /// Returns current resident entry count.
    #[must_use]
    pub fn len(&self) -> usize {
        self.read_state().map.len()
    }

    /// Returns `true` when the cache holds zero entries.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// Broadcasts a cache invalidation event inside `tx` on [`CACHE_INVALIDATE_CHANNEL`].
pub async fn notify_cache_invalidation(
    tx: &mut Transaction<'_, Postgres>,
    payload: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT pg_notify($1, $2)")
        .bind(CACHE_INVALIDATE_CHANNEL)
        .bind(payload)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

/// Spawns a resilient `LISTEN medbrains_cache_invalidate` task invoking `on_payload` per event.
///
/// Emits `"*"` on reconnect so listeners can clear any entries missed while disconnected.
pub fn spawn_invalidation_listener<F>(pool: PgPool, on_payload: F)
where
    F: Fn(&str) + Send + Sync + 'static,
{
    tokio::spawn(async move {
        let mut backoff = Duration::from_secs(1);
        let mut connected_once = false;
        loop {
            match PgListener::connect_with(&pool).await {
                Ok(mut listener) => {
                    if let Err(err) = listener.listen(CACHE_INVALIDATE_CHANNEL).await {
                        tracing::warn!(%err, "metadata_cache: LISTEN failed");
                    } else {
                        if connected_once {
                            on_payload("*");
                        }
                        connected_once = true;
                        backoff = Duration::from_secs(1);
                        while let Ok(notif) = listener.recv().await {
                            on_payload(notif.payload());
                        }
                    }
                }
                Err(err) => {
                    tracing::warn!(%err, "metadata_cache: PgListener connect failed");
                }
            }
            tokio::time::sleep(backoff).await;
            backoff = (backoff * 2).min(Duration::from_secs(30));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Proves cache hits return values, capacity stays bounded, and explicit invalidation evicts immediately.
    #[test]
    fn bounded_ttl_cache_hits_evicts_and_invalidates() {
        let cache = BoundedTtlCache::new(2, Duration::from_secs(60));
        assert!(cache.is_empty());
        cache.insert("t1", "UTC");
        cache.insert("t2", "Asia/Kolkata");
        assert_eq!(cache.get(&"t1"), Some("UTC"));
        assert_eq!(cache.len(), 2);

        // Inserting a 3rd entry evicts the oldest so capacity stays bounded at 2
        cache.insert("t3", "Asia/Dubai");
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.get(&"t3"), Some("Asia/Dubai"));

        cache.invalidate(&"t3");
        assert_eq!(cache.get(&"t3"), None);
    }

    /// Proves expired entries are never served after TTL elapses.
    #[test]
    fn expired_entries_return_none() {
        let cache = BoundedTtlCache::new(4, Duration::from_nanos(1));
        cache.insert("k", "v");
        std::thread::sleep(Duration::from_millis(2));
        assert_eq!(cache.get(&"k"), None);
    }

    /// Proves a slow cache-aside read cannot repopulate stale data after `invalidate` or `clear`.
    #[test]
    fn stale_cache_aside_insert_rejected_after_invalidation() {
        let cache = BoundedTtlCache::new(2, Duration::from_secs(60));
        let (slow_t1, slow_t2) = (cache.generation(&"t1"), cache.generation(&"t2"));
        cache.invalidate(&"t1");
        assert!(!cache.insert_if_current("t1", "stale", slow_t1));
        assert_eq!(cache.get(&"t1"), None);
        assert!(cache.insert_if_current("t2", "ok", slow_t2));

        let fresh_t1 = cache.generation(&"t1");
        assert!(cache.insert_if_current("t1", "fresh", fresh_t1));
        assert_eq!(cache.get(&"t1"), Some("fresh"));

        let pre_clear = cache.generation(&"t1");
        cache.clear();
        assert!(!cache.insert_if_current("t1", "stale-clear", pre_clear));

        let pre_compact = cache.generation(&"k1");
        for k in ["k1", "k2", "k3"] {
            cache.invalidate(&k);
        }
        assert!(!cache.insert_if_current("k1", "stale-compact", pre_compact));
        assert!(cache.insert_if_current("k1", "fresh-compact", cache.generation(&"k1")));
    }
}
