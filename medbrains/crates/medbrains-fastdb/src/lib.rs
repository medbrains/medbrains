//! Unified fast-DB middle layer for `MedBrains`.
//!
//! Provides MUMPS/YottaDB-style ordered hierarchical B-tree globals
//! (`^GLOBAL(tenant, sub1, sub2, ...)`) backed by pure-Rust ACID `redb`,
//! supporting `prefix_scan`, `$ORDER` (`next_subscript`), and atomic batches.
//! Companion `TempStore` (TTL temp hash tables, atomic `take_once`) follows in Slice F1b.

#![forbid(unsafe_code)]

pub mod global_store;

pub use global_store::{GlobalEntry, GlobalOp, GlobalStore};

use thiserror::Error;
use uuid::Uuid;

/// Errors returned by [`GlobalStore`] and key encoding.
#[derive(Debug, Error)]
pub enum FastDbError {
    /// Global name or subscript is empty or contains an embedded NUL (`\0`) byte.
    #[error("invalid global key component: {0}")]
    InvalidKey(&'static str),
    /// Underlying storage engine error.
    #[error("storage error: {0}")]
    Storage(String),
}

/// Tenant-scoped hierarchical key equivalent to a MUMPS global reference
/// `^GLOBAL(tenant_id, sub_1, sub_2, ...)`.
///
/// Encoded as `[tenant_id(16) || global || 0x00 || sub_1 || 0x00 || ...]`,
/// guaranteeing strict lexicographical ordering per subscript and making
/// cross-tenant scans structurally impossible.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct GlobalKey {
    bytes: Vec<u8>,
}

impl GlobalKey {
    /// Encode a tenant-scoped global key with zero or more ordered subscripts.
    ///
    /// # Errors
    /// Returns [`FastDbError::InvalidKey`] if `global` is empty or any part contains `\0`.
    pub fn new(tenant_id: Uuid, global: &str, subscripts: &[&str]) -> Result<Self, FastDbError> {
        let mut bytes = encode_prefix(tenant_id, global, subscripts)?;
        if subscripts.is_empty() {
            return Err(FastDbError::InvalidKey(
                "at least one subscript is required",
            ));
        }
        bytes.shrink_to_fit();
        Ok(Self { bytes })
    }

    /// Raw lexicographically ordered key bytes.
    #[must_use]
    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes
    }

    /// Decode the trailing subscripts after a known `(tenant_id, global, prefix)` header.
    #[must_use]
    pub fn decode_tail(raw: &[u8], prefix_len: usize) -> Vec<String> {
        let tail = raw.get(prefix_len..).unwrap_or_default();
        let trimmed = tail.strip_suffix(&[0]).unwrap_or(tail);
        if trimmed.is_empty() {
            return Vec::new();
        }
        trimmed
            .split(|b| *b == 0)
            .map(|seg| String::from_utf8_lossy(seg).into_owned())
            .collect()
    }
}

/// Encode `[tenant_id(16) || global || 0x00 || prefix_subs...]` for range/prefix scans.
pub(crate) fn encode_prefix(
    tenant_id: Uuid,
    global: &str,
    prefix: &[&str],
) -> Result<Vec<u8>, FastDbError> {
    if global.is_empty() || global.as_bytes().contains(&0) {
        return Err(FastDbError::InvalidKey(
            "global name must be non-empty without NUL",
        ));
    }
    let cap = 16 + global.len() + 1 + prefix.iter().map(|s| s.len() + 1).sum::<usize>();
    let mut out = Vec::with_capacity(cap);
    out.extend_from_slice(tenant_id.as_bytes());
    out.extend_from_slice(global.as_bytes());
    out.push(0);
    for sub in prefix {
        if sub.as_bytes().contains(&0) {
            return Err(FastDbError::InvalidKey("subscript must not contain NUL"));
        }
        out.extend_from_slice(sub.as_bytes());
        out.push(0);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use super::{FastDbError, GlobalKey, encode_prefix};

    #[test]
    fn rejects_empty_or_nul_keys_and_isolates_tenants() -> Result<(), FastDbError> {
        let (t1, t2) = (Uuid::from_u128(1), Uuid::from_u128(2));
        assert!(matches!(
            GlobalKey::new(t1, "", &["a"]),
            Err(FastDbError::InvalidKey(_))
        ));
        assert!(matches!(
            GlobalKey::new(t1, "MBBLK", &[]),
            Err(FastDbError::InvalidKey(_))
        ));
        assert!(matches!(
            GlobalKey::new(t1, "MBBLK", &["bad\0sub"]),
            Err(FastDbError::InvalidKey(_))
        ));
        let k1 = GlobalKey::new(t1, "MBBLK", &["INDX", "LKSM", "p1"])?;
        let k2 = GlobalKey::new(t2, "MBBLK", &["INDX", "LKSM", "p1"])?;
        assert_ne!(k1.as_bytes(), k2.as_bytes());
        let pfx = encode_prefix(t1, "MBBLK", &["INDX"])?;
        assert!(k1.as_bytes().starts_with(&pfx));
        assert!(!k2.as_bytes().starts_with(&pfx));
        assert_eq!(
            GlobalKey::decode_tail(k1.as_bytes(), pfx.len()),
            vec!["LKSM", "p1"]
        );
        Ok(())
    }
}
