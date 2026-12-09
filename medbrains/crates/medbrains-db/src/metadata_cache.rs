//! Bounded in-process TTL cache for hot tenant metadata & catalogs + `LISTEN/NOTIFY` invalidation.
//!
//! Keeps repeated per-request reads (tenant timezone, brick flags, formulary metadata)
//! under `<1 ms` in RAM without unbounded heap growth, while allowing any replica to
//! invalidate entries across the fleet via `pg_notify('medbrains_cache_invalidate', ...)`.

use std::collections::HashMap;
use std::hash::Hash;
use std::sync::RwLock;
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

/// Bounded-capacity TTL cache safe for concurrent reads across Axum worker threads.
#[derive(Debug)]
pub struct BoundedTtlCache<K, V> {
    max_entries: usize,
    ttl: Duration,
    inner: RwLock<HashMap<K, CacheEntry<V>>>,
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
            inner: RwLock::new(HashMap::new()),
        }
    }

    /// Returns a cloned cached value when present and unexpired.
    #[must_use]
    pub fn get(&self, key: &K) -> Option<V> {
        let map = self
            .inner
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let val = map
            .get(key)
            .filter(|entry| entry.inserted_at.elapsed() <= self.ttl)
            .map(|entry| entry.value.clone());
        drop(map);
        val
    }

    /// Inserts or refreshes `key`, evicting expired or oldest-inserted entries when full.
    pub fn insert(&self, key: K, value: V) {
        let mut map = self
            .inner
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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

    /// Removes one key immediately (e.g., after an admin write or `LISTEN/NOTIFY` event).
    pub fn invalidate(&self, key: &K) {
        let mut map = self
            .inner
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        map.remove(key);
    }

    /// Clears all entries in this cache.
    pub fn clear(&self) {
        let mut map = self
            .inner
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        map.clear();
    }

    /// Returns current resident entry count.
    #[must_use]
    pub fn len(&self) -> usize {
        self.inner
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .len()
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
}
