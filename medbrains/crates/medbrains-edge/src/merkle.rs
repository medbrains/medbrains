//! Merkle-chain audit ledger for the edge node.
//!
//! Every CRDT op the edge accepts goes through here first, getting
//! sealed into a SHA-256 hash chain. The chain tip is shipped to
//! cloud on reconnect; cloud's audit-chain verifier can detect any
//! gap or tamper attempt because every op includes the prior hash in
//! its preimage.
//!
//! On-disk layout: append-only file
//! `<base>/<tenant_id>.chain.log`. Each line is one entry, never
//! truncated, never rewritten. New chain segments rotate when the
//! file exceeds 100 MB to keep ops verifiable in chunks; rotation
//! seals the prior file with a final entry whose payload is the
//! file's SHA-256 and whose chain-link is the prior tip.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use thiserror::Error;
use time::{OffsetDateTime, UtcOffset};
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum MerkleError {
    #[error("io: {0}")]
    Io(#[from] std::io::Error),

    #[error("serde_json: {0}")]
    Serde(#[from] serde_json::Error),

    #[error(
        "chain integrity violation at offset {offset}: expected prev_hash {expected}, got {actual}"
    )]
    Integrity {
        offset: u64,
        expected: String,
        actual: String,
    },

    #[error("hex decode failed: {0}")]
    Hex(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChainEntry {
    pub seq: u64,
    pub tenant_id: Uuid,
    pub doc_id: String,
    pub op_kind: String,
    pub op_bytes_b64: String,
    #[serde(with = "utc_rfc3339")]
    pub at: OffsetDateTime,
    /// SHA-256 hex of the prior entry. All zeros for seq=0.
    pub prev_hash: String,
    /// SHA-256 hex of this entry's preimage (everything above except
    /// `entry_hash` itself, JSON-serialized in a canonical order).
    pub entry_hash: String,
}

#[derive(Debug, Clone)]
pub struct MerkleAudit {
    base: PathBuf,
}

impl MerkleAudit {
    pub fn new(base: impl Into<PathBuf>) -> Self {
        Self { base: base.into() }
    }

    pub fn default_base() -> Self {
        Self::new("/var/lib/medbrains-edge/chain")
    }

    fn chain_path(&self, tenant_id: Uuid) -> PathBuf {
        self.base.join(format!("{tenant_id}.chain.log"))
    }

    /// Append a new entry. Reads the prior entry's hash to chain.
    pub async fn append(
        &self,
        tenant_id: Uuid,
        doc_id: &str,
        op_kind: &str,
        op_bytes: &[u8],
    ) -> Result<ChainEntry, MerkleError> {
        let path = self.chain_path(tenant_id);
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }

        let (prev_hash, next_seq) = self.tip(tenant_id).await?;

        let entry = ChainEntry {
            seq: next_seq,
            tenant_id,
            doc_id: doc_id.to_owned(),
            op_kind: op_kind.to_owned(),
            op_bytes_b64: base64_encode(op_bytes),
            at: OffsetDateTime::now_utc(),
            prev_hash,
            entry_hash: String::new(),
        };
        let entry = seal(entry);

        let line = format!("{}\n", serde_json::to_string(&entry)?);
        let mut file = tokio::fs::OpenOptions::new()
            .append(true)
            .create(true)
            .open(&path)
            .await?;
        use tokio::io::AsyncWriteExt;
        file.write_all(line.as_bytes()).await?;
        file.flush().await?;

        Ok(entry)
    }

    /// Get the current chain tip hash + next sequence number for a
    /// tenant. Returns (zeros, 0) for a fresh chain.
    pub async fn tip(&self, tenant_id: Uuid) -> Result<(String, u64), MerkleError> {
        let path = self.chain_path(tenant_id);
        let bytes = match tokio::fs::read(&path).await {
            Ok(b) => b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((zeros(), 0)),
            Err(e) => return Err(e.into()),
        };
        let last_line = bytes.split(|&b| b == b'\n').rfind(|s| !s.is_empty());
        let Some(line) = last_line else {
            return Ok((zeros(), 0));
        };
        let entry: ChainEntry = serde_json::from_slice(line)?;
        Ok((entry.entry_hash, entry.seq + 1))
    }

    /// Walk every entry, verifying each links to the prior. Returns
    /// the final tip hash + count, or an [`MerkleError::Integrity`]
    /// pointing at the first bad offset.
    pub async fn verify(&self, tenant_id: Uuid) -> Result<(String, u64), MerkleError> {
        let path = self.chain_path(tenant_id);
        let bytes = match tokio::fs::read(&path).await {
            Ok(b) => b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((zeros(), 0)),
            Err(e) => return Err(e.into()),
        };
        let mut prev_hash = zeros();
        let mut count = 0u64;
        let mut offset = 0u64;
        for line in bytes.split(|&b| b == b'\n') {
            if line.is_empty() {
                offset += 1;
                continue;
            }
            let entry: ChainEntry = serde_json::from_slice(line)?;
            if entry.prev_hash != prev_hash {
                return Err(MerkleError::Integrity {
                    offset,
                    expected: prev_hash,
                    actual: entry.prev_hash,
                });
            }
            // Recompute the preimage hash and compare
            let cleared = ChainEntry {
                entry_hash: String::new(),
                ..entry.clone()
            };
            let recomputed = compute_hash(&cleared);
            if recomputed != entry.entry_hash {
                return Err(MerkleError::Integrity {
                    offset,
                    expected: recomputed,
                    actual: entry.entry_hash,
                });
            }
            prev_hash = entry.entry_hash;
            count += 1;
            offset += line.len() as u64 + 1;
        }
        Ok((prev_hash, count))
    }
}

fn seal(mut entry: ChainEntry) -> ChainEntry {
    entry.entry_hash = compute_hash(&entry);
    entry
}

fn compute_hash(entry: &ChainEntry) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(entry.seq.to_le_bytes());
    h.update(entry.tenant_id.as_bytes());
    h.update(entry.doc_id.as_bytes());
    h.update(entry.op_kind.as_bytes());
    h.update(entry.op_bytes_b64.as_bytes());
    h.update(format_utc_rfc3339(entry.at, "+00:00").as_bytes());
    h.update(entry.prev_hash.as_bytes());
    let digest = h.finalize();
    hex_encode(&digest)
}

/// Formats an instant in UTC with chrono's 0/3/6/9-digit fractional seconds.
///
/// Matches `chrono::DateTime<Utc>::to_rfc3339()` when `suffix` is `"+00:00"` and
/// chrono's JSON wire format when `suffix` is `"Z"`, keeping pre-existing Merkle
/// audit chains byte-identical.
fn format_utc_rfc3339(at: OffsetDateTime, suffix: &str) -> String {
    let at = at.to_offset(UtcOffset::UTC);
    let ns = at.nanosecond();
    let frac = if ns == 0 {
        String::new()
    } else if ns.is_multiple_of(1_000_000) {
        format!(".{:03}", ns / 1_000_000)
    } else if ns.is_multiple_of(1_000) {
        format!(".{:06}", ns / 1_000)
    } else {
        format!(".{ns:09}")
    };
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}{frac}{suffix}",
        at.year(),
        u8::from(at.month()),
        at.day(),
        at.hour(),
        at.minute(),
        at.second()
    )
}

mod utc_rfc3339 {
    use serde::{Deserialize, Deserializer, Serializer};
    use time::format_description::well_known::Rfc3339;
    use time::{OffsetDateTime, UtcOffset};

    /// Serializes a UTC instant using chrono's exact `Z` + 0/3/6/9-digit JSON form.
    pub(super) fn serialize<S: Serializer>(at: &OffsetDateTime, ser: S) -> Result<S::Ok, S::Error> {
        ser.serialize_str(&super::format_utc_rfc3339(*at, "Z"))
    }

    /// Deserializes an RFC 3339 timestamp string and normalizes it to UTC.
    pub(super) fn deserialize<'de, D: Deserializer<'de>>(
        de: D,
    ) -> Result<OffsetDateTime, D::Error> {
        let raw = String::deserialize(de)?;
        OffsetDateTime::parse(&raw, &Rfc3339)
            .map(|dt| dt.to_offset(UtcOffset::UTC))
            .map_err(serde::de::Error::custom)
    }
}

fn zeros() -> String {
    "0".repeat(64)
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

fn base64_encode(bytes: &[u8]) -> String {
    let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() * 4 / 3) + 4);
    let mut buf = 0u32;
    let mut buf_len = 0u32;
    for &b in bytes {
        buf = (buf << 8) | u32::from(b);
        buf_len += 8;
        while buf_len >= 6 {
            buf_len -= 6;
            let idx = ((buf >> buf_len) & 0x3F) as usize;
            out.push(alphabet[idx] as char);
        }
    }
    if buf_len > 0 {
        let idx = ((buf << (6 - buf_len)) & 0x3F) as usize;
        out.push(alphabet[idx] as char);
    }
    while !out.len().is_multiple_of(4) {
        out.push('=');
    }
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[tokio::test]
    async fn append_and_verify() {
        let dir = TempDir::new().unwrap();
        let m = MerkleAudit::new(dir.path());
        let tenant = Uuid::new_v4();
        m.append(tenant, "doc1", "set", b"first op").await.unwrap();
        m.append(tenant, "doc1", "set", b"second op").await.unwrap();
        m.append(tenant, "doc2", "del", b"third op").await.unwrap();

        let (tip, count) = m.verify(tenant).await.unwrap();
        assert_eq!(count, 3);
        assert_ne!(tip, zeros());
    }

    #[tokio::test]
    async fn tip_advances() {
        let dir = TempDir::new().unwrap();
        let m = MerkleAudit::new(dir.path());
        let tenant = Uuid::new_v4();
        let (h0, s0) = m.tip(tenant).await.unwrap();
        assert_eq!(h0, zeros());
        assert_eq!(s0, 0);

        let e1 = m.append(tenant, "d", "k", b"x").await.unwrap();
        let (h1, s1) = m.tip(tenant).await.unwrap();
        assert_eq!(h1, e1.entry_hash);
        assert_eq!(s1, 1);
    }

    #[tokio::test]
    async fn detects_tampering() {
        let dir = TempDir::new().unwrap();
        let m = MerkleAudit::new(dir.path());
        let tenant = Uuid::new_v4();
        m.append(tenant, "d", "k", b"a").await.unwrap();
        m.append(tenant, "d", "k", b"b").await.unwrap();

        // Manually corrupt the on-disk chain
        let path = m.chain_path(tenant);
        let mut content = std::fs::read_to_string(&path).unwrap();
        content = content.replace("\"k\"", "\"K\""); // change op_kind
        std::fs::write(&path, content).unwrap();

        let err = m.verify(tenant).await.unwrap_err();
        assert!(matches!(err, MerkleError::Integrity { .. }));
    }

    /// Asserts our UTC RFC 3339 formatter matches the chrono wire-format golden byte-for-byte.
    #[test]
    fn rfc3339_matches_wire_format_golden() {
        let at = |ns: i128| OffsetDateTime::from_unix_timestamp_nanos(ns).expect("in range");
        let ist = UtcOffset::from_hms(5, 30, 0).expect("IST");
        let cases = [
            (
                1_795_152_600_000_000_000,
                "2026-11-20T05:30:00+00:00",
                "2026-11-20T05:30:00Z",
            ),
            (
                1_795_152_600_120_000_000,
                "2026-11-20T05:30:00.120+00:00",
                "2026-11-20T05:30:00.120Z",
            ),
            (
                1_795_152_600_123_400_000,
                "2026-11-20T05:30:00.123400+00:00",
                "2026-11-20T05:30:00.123400Z",
            ),
            (
                1_795_152_600_123_456_789,
                "2026-11-20T05:30:00.123456789+00:00",
                "2026-11-20T05:30:00.123456789Z",
            ),
            (
                1_798_747_200_000_000_000,
                "2026-12-31T20:00:00+00:00",
                "2026-12-31T20:00:00Z",
            ),
            (
                1_835_395_200_000_000_000,
                "2028-02-29T00:00:00+00:00",
                "2028-02-29T00:00:00Z",
            ),
            (
                915_148_799_999_999_999,
                "1998-12-31T23:59:59.999999999+00:00",
                "1998-12-31T23:59:59.999999999Z",
            ),
        ];
        for (ns, rfc, z) in cases {
            assert_eq!(format_utc_rfc3339(at(ns), "+00:00"), rfc);
            assert_eq!(format_utc_rfc3339(at(ns).to_offset(ist), "Z"), z);
        }
    }

    /// Proves on-disk Merkle audit logs sealed by chrono re-verify across all 4 sub-second tiers.
    #[tokio::test]
    async fn verifies_existing_chrono_written_chain() {
        let dir = TempDir::new().unwrap();
        let m = MerkleAudit::new(dir.path());
        let tenant = Uuid::parse_str("11111111-2222-3333-4444-555555555555").unwrap();
        let legacy_chain = concat!(
            "{\"seq\":0,\"tenant_id\":\"11111111-2222-3333-4444-555555555555\",\"doc_id\":\"doc-a\",\"op_kind\":\"set\",\"op_bytes_b64\":\"Zmlyc3Q=\",\"at\":\"2026-11-20T05:30:00Z\",\"prev_hash\":\"0000000000000000000000000000000000000000000000000000000000000000\",\"entry_hash\":\"d40630873ce98823481dc8fdc636b44fbcbd55a823cf9b9c8dcecec0ca195b72\"}\n",
            "{\"seq\":1,\"tenant_id\":\"11111111-2222-3333-4444-555555555555\",\"doc_id\":\"doc-a\",\"op_kind\":\"set\",\"op_bytes_b64\":\"c2Vjb25k\",\"at\":\"2026-11-20T05:30:00.120Z\",\"prev_hash\":\"d40630873ce98823481dc8fdc636b44fbcbd55a823cf9b9c8dcecec0ca195b72\",\"entry_hash\":\"c26b142d72ea515244836ea77ce582c7b4c08f2588f0bc5bdcf98ec7c8393baa\"}\n",
            "{\"seq\":2,\"tenant_id\":\"11111111-2222-3333-4444-555555555555\",\"doc_id\":\"doc-b\",\"op_kind\":\"del\",\"op_bytes_b64\":\"dGhpcmQ=\",\"at\":\"2026-11-20T05:30:00.123400Z\",\"prev_hash\":\"c26b142d72ea515244836ea77ce582c7b4c08f2588f0bc5bdcf98ec7c8393baa\",\"entry_hash\":\"a86d7cacb5bdd323c66dcc7d27c2b6d84e6cb75da0687d554510375bbdd7aaeb\"}\n",
            "{\"seq\":3,\"tenant_id\":\"11111111-2222-3333-4444-555555555555\",\"doc_id\":\"doc-b\",\"op_kind\":\"set\",\"op_bytes_b64\":\"Zm91cnRo\",\"at\":\"2026-11-20T05:30:00.123456789Z\",\"prev_hash\":\"a86d7cacb5bdd323c66dcc7d27c2b6d84e6cb75da0687d554510375bbdd7aaeb\",\"entry_hash\":\"7ba1bc55df52bf787386641e33b5ae3cb4b95d0609b0704ad2579e1d365a40da\"}\n",
        );
        std::fs::write(m.chain_path(tenant), legacy_chain).unwrap();

        let (tip, count) = m.verify(tenant).await.unwrap();
        assert_eq!(count, 4);
        assert_eq!(
            tip,
            "7ba1bc55df52bf787386641e33b5ae3cb4b95d0609b0704ad2579e1d365a40da"
        );
    }
}
