//! Bounded TTL cache for clinical corpus search queries.

use std::{
    collections::HashMap,
    sync::{LazyLock, RwLock},
    time::{Duration, Instant},
};
use uuid::Uuid;

use crate::ClinicalCorpusEntry;

const CLINICAL_CORPUS_CACHE_TTL: Duration = Duration::from_secs(600);
/// Hard cap on cached search keys so unbounded user queries cannot exhaust RAM.
const CLINICAL_CORPUS_CACHE_MAX_ENTRIES: usize = 2_048;

#[derive(Debug, Clone, Eq, Hash, PartialEq)]
pub(crate) struct ClinicalCorpusCacheKey {
    pub(crate) tenant_id: Uuid,
    pub(crate) term: String,
    pub(crate) section: Option<String>,
    pub(crate) corpus_type: Option<String>,
    pub(crate) limit: i64,
}

#[derive(Debug, Clone)]
struct ClinicalCorpusCacheEntry {
    fetched_at: Instant,
    rows: Vec<ClinicalCorpusEntry>,
}

static CLINICAL_CORPUS_SEARCH_CACHE: LazyLock<
    RwLock<HashMap<ClinicalCorpusCacheKey, ClinicalCorpusCacheEntry>>,
> = LazyLock::new(|| RwLock::new(HashMap::new()));

/// Look up a fresh clinical corpus search result by key.
pub(crate) fn read_clinical_corpus_cache(
    key: &ClinicalCorpusCacheKey,
) -> Option<Vec<ClinicalCorpusEntry>> {
    let cache = CLINICAL_CORPUS_SEARCH_CACHE.read().ok()?;
    let entry = cache.get(key)?;
    if entry.fetched_at.elapsed() > CLINICAL_CORPUS_CACHE_TTL {
        return None;
    }
    Some(entry.rows.clone())
}

/// Insert into a bounded TTL map, pruning expired entries and evicting the oldest
/// key when the map reaches `max_entries`.
fn insert_bounded(
    cache: &mut HashMap<ClinicalCorpusCacheKey, ClinicalCorpusCacheEntry>,
    key: ClinicalCorpusCacheKey,
    rows: Vec<ClinicalCorpusEntry>,
    max_entries: usize,
) {
    if cache.len() >= max_entries && !cache.contains_key(&key) {
        cache.retain(|_, entry| entry.fetched_at.elapsed() <= CLINICAL_CORPUS_CACHE_TTL);
        if cache.len() >= max_entries
            && let Some(oldest_key) = cache
                .iter()
                .min_by_key(|(_, entry)| entry.fetched_at)
                .map(|(k, _)| k.clone())
        {
            cache.remove(&oldest_key);
        }
    }
    cache.insert(
        key,
        ClinicalCorpusCacheEntry {
            fetched_at: Instant::now(),
            rows,
        },
    );
}

/// Store a clinical corpus search result in the bounded process cache.
pub(crate) fn write_clinical_corpus_cache(
    key: ClinicalCorpusCacheKey,
    rows: Vec<ClinicalCorpusEntry>,
) {
    if let Ok(mut cache) = CLINICAL_CORPUS_SEARCH_CACHE.write() {
        insert_bounded(&mut cache, key, rows, CLINICAL_CORPUS_CACHE_MAX_ENTRIES);
    }
}

/// Clear all cached clinical corpus search entries after a tenant edit.
pub(crate) fn clear_clinical_corpus_cache() {
    if let Ok(mut cache) = CLINICAL_CORPUS_SEARCH_CACHE.write() {
        cache.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::{ClinicalCorpusCacheKey, insert_bounded};
    use std::collections::HashMap;
    use uuid::Uuid;

    fn sample_key(term: &str) -> ClinicalCorpusCacheKey {
        ClinicalCorpusCacheKey {
            tenant_id: Uuid::nil(),
            term: term.to_owned(),
            section: None,
            corpus_type: None,
            limit: 10,
        }
    }

    #[test]
    fn evicts_when_reaching_capacity() {
        let mut cache = HashMap::new();
        for i in 0..5 {
            insert_bounded(&mut cache, sample_key(&format!("q-{i}")), Vec::new(), 3);
        }
        assert_eq!(cache.len(), 3);
    }
}
