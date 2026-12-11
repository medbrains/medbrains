//! AI cost/cache/cap (`MB-239`), OCR provider trait (`MB-240`), and translation cache (`MB-241`).

use std::collections::{HashMap, VecDeque};
use std::fmt::Write;
use std::hash::Hash;

use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[rustfmt::skip]
const SHA256_K: [u32; 64] = [
    0x428a_2f98, 0x7137_4491, 0xb5c0_fbcf, 0xe9b5_dba5, 0x3956_c25b, 0x59f1_11f1, 0x923f_82a4, 0xab1c_5ed5,
    0xd807_aa98, 0x1283_5b01, 0x2431_85be, 0x550c_7dc3, 0x72be_5d74, 0x80de_b1fe, 0x9bdc_06a7, 0xc19b_f174,
    0xe49b_69c1, 0xefbe_4786, 0x0fc1_9dc6, 0x240c_a1cc, 0x2de9_2c6f, 0x4a74_84aa, 0x5cb0_a9dc, 0x76f9_88da,
    0x983e_5152, 0xa831_c66d, 0xb003_27c8, 0xbf59_7fc7, 0xc6e0_0bf3, 0xd5a7_9147, 0x06ca_6351, 0x1429_2967,
    0x27b7_0a85, 0x2e1b_2138, 0x4d2c_6dfc, 0x5338_0d13, 0x650a_7354, 0x766a_0abb, 0x81c2_c92e, 0x9272_2c85,
    0xa2bf_e8a1, 0xa81a_664b, 0xc24b_8b70, 0xc76c_51a3, 0xd192_e819, 0xd699_0624, 0xf40e_3585, 0x106a_a070,
    0x19a4_c116, 0x1e37_6c08, 0x2748_774c, 0x34b0_bcb5, 0x391c_0cb3, 0x4ed8_aa4a, 0x5b9c_ca4f, 0x682e_6ff3,
    0x748f_82ee, 0x78a5_636f, 0x84c8_7814, 0x8cc7_0208, 0x90be_fffa, 0xa450_6ceb, 0xbef9_a3f7, 0xc671_78f2,
];

/// Compresses one 64-byte SHA-256 block into `state`.
fn compress_block(state: &mut [u32; 8], block: &[u8; 64]) {
    let mut s = [0u32; 64];
    for (dst, w) in s.iter_mut().take(16).zip(block.as_chunks::<4>().0) {
        *dst = u32::from_be_bytes(*w);
    }
    for i in 16..64 {
        let s0 = s[i - 15].rotate_right(7) ^ s[i - 15].rotate_right(18) ^ (s[i - 15] >> 3);
        let s1 = s[i - 2].rotate_right(17) ^ s[i - 2].rotate_right(19) ^ (s[i - 2] >> 10);
        s[i] = s[i - 16]
            .wrapping_add(s0)
            .wrapping_add(s[i - 7].wrapping_add(s1));
    }
    let mut v = *state;
    for i in 0..64 {
        let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
        let t1 = v[7]
            .wrapping_add(s1)
            .wrapping_add((v[4] & v[5]) ^ ((!v[4]) & v[6]));
        let t1 = t1.wrapping_add(SHA256_K[i]).wrapping_add(s[i]);
        let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
        let t2 = s0.wrapping_add((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]));
        v.rotate_right(1);
        v[4] = v[4].wrapping_add(t1);
        v[0] = t1.wrapping_add(t2);
    }
    for (dst, add) in state.iter_mut().zip(v) {
        *dst = dst.wrapping_add(add);
    }
}

/// Computes lowercase hex SHA-256 (FIPS 180-4) for cache keys and document digests.
pub fn sha256_hex(data: &[u8]) -> String {
    #[rustfmt::skip]
    let mut state = [
        0x6a09_e667, 0xbb67_ae85, 0x3c6e_f372, 0xa54f_f53a,
        0x510e_527f, 0x9b05_688c, 0x1f83_d9ab, 0x5be0_cd19,
    ];
    let mut msg = data.to_vec();
    msg.push(0x80);
    msg.resize(msg.len() + (56usize.wrapping_sub(msg.len()) % 64), 0);
    let bits = u64::try_from(data.len()).unwrap_or(0).wrapping_mul(8);
    msg.extend_from_slice(&bits.to_be_bytes());
    for block in msg.as_chunks::<64>().0 {
        compress_block(&mut state, block);
    }
    let mut out = String::with_capacity(64);
    for w in state {
        let _ = write!(out, "{w:08x}");
    }
    out
}

/// Bounded LRU store shared by prompt and translation caches.
#[derive(Debug, Default)]
struct BoundedLru<K, V> {
    cap: usize,
    map: HashMap<K, V>,
    order: VecDeque<K>,
}

impl<K: Eq + Hash + Clone, V> BoundedLru<K, V> {
    /// Moves `key` to the MRU tail and returns its value if present.
    fn get(&mut self, key: &K) -> Option<&V> {
        self.map.contains_key(key).then_some(())?;
        self.order.retain(|k| k != key);
        self.order.push_back(key.clone());
        self.map.get(key)
    }

    /// Inserts `(key, value)`, returning true if an older entry was evicted.
    fn insert(&mut self, key: K, value: V) -> bool {
        if self.cap == 0 {
            return false;
        }
        let full = !self.map.contains_key(&key) && self.map.len() >= self.cap;
        let old = full.then(|| self.order.pop_front()).flatten();
        let evicted = old.is_some_and(|o| self.map.remove(&o).is_some());
        self.order.retain(|k| k != &key);
        self.order.push_back(key.clone());
        self.map.insert(key, value);
        evicted
    }
}

/// Model execution tier chosen by the AI budget router (`MB-239`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiTier {
    LocalOnPrem,
    HostedFast,
    HostedReasoning,
}

/// Outcome of an AI spend-cap check; fails closed with `CapExceeded` (`MB-239`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BudgetDecision {
    Allowed(AiTier),
    CapExceeded,
}

/// Per-tenant minor-unit spend caps, running totals, and active billing date (`MB-239`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct TenantBudget {
    pub daily_cap: u64,
    pub monthly_cap: u64,
    pub daily_spent: u64,
    pub monthly_spent: u64,
    pub active_day: Option<NaiveDate>,
}
/// Per-tenant AI spend-cap tracker, tier router, and bounded LRU prompt cache (`MB-239`).
#[derive(Debug, Default)]
pub struct AiBudgetTracker {
    budgets: HashMap<Uuid, TenantBudget>,
    cache: BoundedLru<String, String>,
}
impl AiBudgetTracker {
    /// Creates a tracker with a bounded prompt cache of `max_entries`.
    pub fn new(max_entries: usize) -> Self {
        let mut s = Self::default();
        s.cache.cap = max_entries;
        s
    }
    /// Updates daily and monthly minor-unit spend caps while preserving running spend.
    pub fn set_tenant_caps(&mut self, id: Uuid, daily_cap: u64, monthly_cap: u64) {
        let b = self.budgets.entry(id).or_default();
        (b.daily_cap, b.monthly_cap) = (daily_cap, monthly_cap);
    }
    /// Computes a deterministic SHA-256 prompt-cache key scoped to tenant and tier.
    pub fn prompt_cache_key(id: Uuid, tier: AiTier, prompt: &str) -> String {
        sha256_hex(format!("medbrains.ai-cache.v1\n{id}\n{tier:?}\n{prompt}").as_bytes())
    }
    /// Routes an AI request to a tier, rolling counters across day/month boundaries.
    pub fn authorize_request(
        &mut self,
        id: Uuid,
        local: bool,
        deep: bool,
        cost: u64,
        on: NaiveDate,
    ) -> BudgetDecision {
        let Some(b) = self.budgets.get_mut(&id) else {
            return BudgetDecision::CapExceeded;
        };
        // utc-date: +1d UTC ceiling covers every hospital timezone (max offset UTC+14 is <= 1 day ahead)
        if on > chrono::Utc::now().date_naive() + chrono::Duration::days(1) {
            return BudgetDecision::CapExceeded;
        }
        let on = b.active_day.map_or(on, |p| on.max(p));
        if let Some(p) = b.active_day.filter(|&p| on > p) {
            b.daily_spent = 0;
            b.monthly_spent *= u64::from((on.year(), on.month()) == (p.year(), p.month()));
        }
        b.active_day = Some(on);
        let (Some(day), Some(mo)) = (
            b.daily_spent.checked_add(cost),
            b.monthly_spent.checked_add(cost),
        ) else {
            return BudgetDecision::CapExceeded;
        };
        if day > b.daily_cap || mo > b.monthly_cap {
            return BudgetDecision::CapExceeded;
        }
        (b.daily_spent, b.monthly_spent) = (day, mo);
        BudgetDecision::Allowed(match (local, deep) {
            (true, _) => AiTier::LocalOnPrem,
            (false, true) => AiTier::HostedReasoning,
            (false, false) => AiTier::HostedFast,
        })
    }

    /// Looks up a cached prompt response and refreshes its LRU recency.
    pub fn get_cached(&mut self, key: &str) -> Option<&str> {
        self.cache.get(&key.to_owned()).map(String::as_str)
    }

    /// Inserts a prompt response into the bounded LRU cache.
    pub fn put_cached(&mut self, key: String, response: String) {
        self.cache.insert(key, response);
    }
}

/// OCR engine backend behind [`OcrProvider`] (`MB-240`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OcrBackend {
    LocalTesseract,
    AwsTextract,
}

/// Extracted text and content digest returned by an [`OcrProvider`] (`MB-240`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OcrResult {
    pub backend: OcrBackend,
    pub text: String,
    pub document_sha256: String,
    pub page_count: u32,
}

/// Failure modes for document OCR extraction (`MB-240`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OcrError {
    EmptyInput,
    UnsupportedMime(String),
    PayloadTooLarge(usize, usize),
}

/// Trait boundary isolating historical-record OCR engines (`MB-240`).
pub trait OcrProvider: Send + Sync {
    /// Extracts text and integrity metadata from raw scanned document bytes.
    fn extract_document(&self, bytes: &[u8], mime: &str) -> Result<OcrResult, OcrError>;
}

/// Offline deterministic [`OcrProvider`] stub and contract verifier (`MB-240`).
#[derive(Debug, Clone, Copy)]
pub struct OfflineOcrVerifier(pub OcrBackend, pub usize);

impl OcrProvider for OfflineOcrVerifier {
    fn extract_document(&self, bytes: &[u8], mime: &str) -> Result<OcrResult, OcrError> {
        match bytes.len() {
            0 => return Err(OcrError::EmptyInput),
            n if n > self.1 => return Err(OcrError::PayloadTooLarge(n, self.1)),
            _ => {}
        }
        let text = match mime {
            "text/plain" => String::from_utf8_lossy(bytes).into_owned(),
            "application/pdf" | "image/png" | "image/jpeg" | "image/tiff" => {
                format!("[ocr:{:?}:{mime}:{}B]", self.0, bytes.len())
            }
            _ => return Err(OcrError::UnsupportedMime(mime.to_owned())),
        };
        Ok(OcrResult {
            backend: self.0,
            text,
            document_sha256: sha256_hex(bytes),
            page_count: 1,
        })
    }
}

/// Hit/miss/eviction metrics for [`TranslationCache`] (`MB-241`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TranslationCacheStats {
    pub hits: u64,
    pub misses: u64,
    pub evictions: u64,
    pub entries: usize,
}

/// Bounded `(source_sha256, target_lang)` cache for patient-language text (`MB-241`).
#[derive(Debug, Default)]
pub struct TranslationCache {
    cache: BoundedLru<(String, String), String>,
    stats: TranslationCacheStats,
}

impl TranslationCache {
    /// Creates a bounded translation cache holding at most `max_entries` items.
    pub fn new(max_entries: usize) -> Self {
        let mut s = Self::default();
        s.cache.cap = max_entries;
        s
    }

    /// Computes the `(source_sha256, normalized_lang)` key.
    pub fn cache_key(src: &str, lang: &str) -> (String, String) {
        (sha256_hex(src.as_bytes()), lang.trim().to_ascii_lowercase())
    }

    /// Returns a cached translation and records hit/miss stats.
    pub fn get(&mut self, src: &str, lang: &str) -> Option<&str> {
        let key = Self::cache_key(src, lang);
        let hit = self.cache.get(&key).map(String::as_str);
        self.stats.hits += u64::from(hit.is_some());
        self.stats.misses += u64::from(hit.is_none());
        hit
    }

    /// Stores a translation, evicting the least recently used entry when full.
    pub fn insert(&mut self, src: &str, lang: &str, translated: String) {
        let ev = self.cache.insert(Self::cache_key(src, lang), translated);
        self.stats.evictions += u64::from(ev);
        self.stats.entries = self.cache.map.len();
    }

    /// Returns current hit, miss, eviction, and entry counts.
    pub const fn stats(&self) -> TranslationCacheStats {
        self.stats
    }
}

#[cfg(test)]
#[path = "ai_gateway_ops_tests.rs"]
mod tests;
