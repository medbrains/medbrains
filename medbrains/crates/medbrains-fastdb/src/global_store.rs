//! MUMPS/YottaDB-style ordered hierarchical B-tree globals backed by `redb`.

use std::fmt::Display;
use std::path::Path;

use redb::{Database, ReadableDatabase, TableDefinition};
use uuid::Uuid;

use crate::{FastDbError, GlobalKey, encode_prefix};

const GLOBALS_TABLE: TableDefinition<'_, &[u8], &[u8]> = TableDefinition::new("medbrains_globals");

/// One scanned entry: trailing subscripts after the scan prefix paired with its raw value.
pub type GlobalEntry = (Vec<String>, Vec<u8>);

/// One atomic mutation inside [`GlobalStore::write_batch`].
#[derive(Debug, Clone)]
pub enum GlobalOp {
    /// Insert or overwrite `key` with `value`.
    Set { key: GlobalKey, value: Vec<u8> },
    /// Remove `key` if present.
    Delete { key: GlobalKey },
}

/// Ordered hierarchical B-tree global store (`^GLOBAL(tenant, sub1, sub2, ...)`).
pub struct GlobalStore {
    db: Database,
}

impl std::fmt::Debug for GlobalStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GlobalStore").finish_non_exhaustive()
    }
}

/// Convert any `redb` error into [`FastDbError::Storage`].
fn storage_err(err: impl Display) -> FastDbError {
    FastDbError::Storage(err.to_string())
}

impl GlobalStore {
    /// Open or create a durable `redb` global database at `path`.
    ///
    /// # Errors
    /// Returns [`FastDbError::Storage`] if opening or initializing fails.
    pub fn open(path: impl AsRef<Path>) -> Result<Self, FastDbError> {
        Self::init(Database::create(path).map_err(storage_err)?)
    }

    /// Create an ephemeral in-memory `redb` global database.
    ///
    /// # Errors
    /// Returns [`FastDbError::Storage`] if initialization fails.
    pub fn in_memory() -> Result<Self, FastDbError> {
        let backend = redb::backends::InMemoryBackend::new();
        let db = Database::builder()
            .create_with_backend(backend)
            .map_err(storage_err)?;
        Self::init(db)
    }

    /// Ensure the backing B-tree table exists before reads run.
    fn init(db: Database) -> Result<Self, FastDbError> {
        let tx = db.begin_write().map_err(storage_err)?;
        tx.open_table(GLOBALS_TABLE).map_err(storage_err)?;
        tx.commit().map_err(storage_err)?;
        Ok(Self { db })
    }

    /// Set a single global node atomically.
    ///
    /// # Errors
    /// Returns [`FastDbError::Storage`] if the write transaction fails.
    pub fn set(&self, key: &GlobalKey, value: &[u8]) -> Result<(), FastDbError> {
        self.write_batch(&[GlobalOp::Set {
            key: key.clone(),
            value: value.to_vec(),
        }])
    }

    /// Delete a single global node atomically.
    ///
    /// # Errors
    /// Returns [`FastDbError::Storage`] if the write transaction fails.
    pub fn delete(&self, key: &GlobalKey) -> Result<(), FastDbError> {
        self.write_batch(&[GlobalOp::Delete { key: key.clone() }])
    }

    /// Apply set/delete operations in one ACID transaction.
    ///
    /// # Errors
    /// Returns [`FastDbError::Storage`] if committing fails.
    pub fn write_batch(&self, ops: &[GlobalOp]) -> Result<(), FastDbError> {
        let tx = self.db.begin_write().map_err(storage_err)?;
        {
            let mut table = tx.open_table(GLOBALS_TABLE).map_err(storage_err)?;
            for op in ops {
                match op {
                    GlobalOp::Set { key, value } => {
                        table
                            .insert(key.as_bytes(), value.as_slice())
                            .map_err(storage_err)?;
                    }
                    GlobalOp::Delete { key } => {
                        table.remove(key.as_bytes()).map_err(storage_err)?;
                    }
                }
            }
        }
        tx.commit().map_err(storage_err)
    }

    /// Read one global node by exact key.
    ///
    /// # Errors
    /// Returns [`FastDbError::Storage`] on read failure.
    pub fn get(&self, key: &GlobalKey) -> Result<Option<Vec<u8>>, FastDbError> {
        let tx = self.db.begin_read().map_err(storage_err)?;
        let table = tx.open_table(GLOBALS_TABLE).map_err(storage_err)?;
        let guard = table.get(key.as_bytes()).map_err(storage_err)?;
        Ok(guard.map(|v| v.value().to_vec()))
    }

    /// Scan up to `limit` entries under `^global(tenant_id, prefix...)` in sorted order.
    ///
    /// # Errors
    /// Returns [`FastDbError::InvalidKey`] or [`FastDbError::Storage`].
    pub fn prefix_scan(
        &self,
        tenant_id: Uuid,
        global: &str,
        prefix: &[&str],
        limit: usize,
    ) -> Result<Vec<GlobalEntry>, FastDbError> {
        let start = encode_prefix(tenant_id, global, prefix)?;
        let tx = self.db.begin_read().map_err(storage_err)?;
        let table = tx.open_table(GLOBALS_TABLE).map_err(storage_err)?;
        let mut out = Vec::new();
        for entry in table.range(start.as_slice()..).map_err(storage_err)? {
            let (k, v) = entry.map_err(storage_err)?;
            let raw = k.value();
            if !raw.starts_with(&start) {
                break;
            }
            out.push((GlobalKey::decode_tail(raw, start.len()), v.value().to_vec()));
            if out.len() >= limit {
                break;
            }
        }
        Ok(out)
    }

    /// MUMPS `$ORDER`: return the next distinct subscript under `prefix` strictly after `after`.
    ///
    /// # Errors
    /// Returns [`FastDbError::InvalidKey`] or [`FastDbError::Storage`].
    pub fn next_subscript(
        &self,
        tenant_id: Uuid,
        global: &str,
        prefix: &[&str],
        after: Option<&str>,
    ) -> Result<Option<String>, FastDbError> {
        let base = encode_prefix(tenant_id, global, prefix)?;
        let seek = match after {
            Some(prev) if prev.as_bytes().contains(&0) => {
                return Err(FastDbError::InvalidKey(
                    "cursor subscript must not contain NUL",
                ));
            }
            Some(prev) => [&base[..], prev.as_bytes(), &[1]].concat(),
            None => base.clone(),
        };
        let tx = self.db.begin_read().map_err(storage_err)?;
        let table = tx.open_table(GLOBALS_TABLE).map_err(storage_err)?;
        let Some(entry) = table.range(seek.as_slice()..).map_err(storage_err)?.next() else {
            return Ok(None);
        };
        let (k, _) = entry.map_err(storage_err)?;
        let raw = k.value();
        if !raw.starts_with(&base) {
            return Ok(None);
        }
        Ok(GlobalKey::decode_tail(raw, base.len()).into_iter().next())
    }
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use crate::{FastDbError, GlobalKey};

    use super::{GlobalOp, GlobalStore};

    #[test]
    fn prefix_scan_order_and_batch_enforce_isolation() -> Result<(), FastDbError> {
        let dir = tempfile::tempdir().map_err(|e| FastDbError::Storage(e.to_string()))?;
        let disk = GlobalStore::open(dir.path().join("globals.redb"))?;
        let store = GlobalStore::in_memory()?;
        let (t1, t2) = (Uuid::from_u128(10), Uuid::from_u128(20));
        let k1 = GlobalKey::new(t1, "MBBLK", &["INDX", "LKSM", "p1"])?;
        let k2 = GlobalKey::new(t1, "MBBLK", &["INDX", "LKSM", "p2"])?;
        let k3 = GlobalKey::new(t1, "MBBLK", &["INDX", "LKSM2", "p3"])?;
        let k_other = GlobalKey::new(t2, "MBBLK", &["INDX", "LKSM", "p9"])?;
        disk.set(&k1, b"disk")?;
        assert_eq!(disk.get(&k1)?, Some(b"disk".to_vec()));
        let set = |key: GlobalKey| GlobalOp::Set {
            key,
            value: b"1".to_vec(),
        };
        store.write_batch(&[set(k1.clone()), set(k2.clone()), set(k3), set(k_other)])?;
        assert_eq!(store.get(&k1)?, Some(b"1".to_vec()));
        assert_eq!(
            store.prefix_scan(t1, "MBBLK", &["INDX", "LKSM"], 10)?.len(),
            2
        );
        let s1 = store.next_subscript(t1, "MBBLK", &["INDX"], None)?;
        assert_eq!(s1.as_deref(), Some("LKSM"));
        let s2 = store.next_subscript(t1, "MBBLK", &["INDX"], s1.as_deref())?;
        assert_eq!(s2.as_deref(), Some("LKSM2"));
        assert_eq!(
            store.next_subscript(t1, "MBBLK", &["INDX"], s2.as_deref())?,
            None
        );
        store.delete(&k2)?;
        assert_eq!(
            store.prefix_scan(t1, "MBBLK", &["INDX", "LKSM"], 10)?.len(),
            1
        );
        Ok(())
    }
}
