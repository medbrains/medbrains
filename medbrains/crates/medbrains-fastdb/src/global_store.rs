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
    /// # Errors
    /// Returns [`FastDbError::Storage`] on open or initialization failure.
    pub fn open(path: impl AsRef<Path>) -> Result<Self, FastDbError> {
        Self::init(Database::create(path).map_err(storage_err)?)
    }

    /// Create an ephemeral in-memory `redb` global database.
    /// # Errors
    /// Returns [`FastDbError::Storage`] on initialization failure.
    pub fn in_memory() -> Result<Self, FastDbError> {
        let db = Database::builder()
            .create_with_backend(redb::backends::InMemoryBackend::new())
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
    /// # Errors
    /// Returns [`FastDbError::Storage`] on commit failure.
    pub fn set(&self, key: &GlobalKey, value: &[u8]) -> Result<(), FastDbError> {
        let op = GlobalOp::Set {
            key: key.clone(),
            value: value.to_vec(),
        };
        self.write_batch(&[op])
    }

    /// Delete a single global node atomically.
    /// # Errors
    /// Returns [`FastDbError::Storage`] on commit failure.
    pub fn delete(&self, key: &GlobalKey) -> Result<(), FastDbError> {
        self.write_batch(&[GlobalOp::Delete { key: key.clone() }])
    }

    /// Apply set/delete operations in one ACID transaction.
    /// # Errors
    /// Returns [`FastDbError::Storage`] on commit failure.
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

    /// Open a read-only handle to the backing globals B-tree table.
    fn read_table(&self) -> Result<redb::ReadOnlyTable<&'static [u8], &'static [u8]>, FastDbError> {
        self.db
            .begin_read()
            .map_err(storage_err)?
            .open_table(GLOBALS_TABLE)
            .map_err(storage_err)
    }

    /// Read one global node by exact key.
    /// # Errors
    /// Returns [`FastDbError::Storage`] on read failure.
    pub fn get(&self, key: &GlobalKey) -> Result<Option<Vec<u8>>, FastDbError> {
        let guard = self
            .read_table()?
            .get(key.as_bytes())
            .map_err(storage_err)?;
        Ok(guard.map(|v| v.value().to_vec()))
    }

    /// Scan up to `limit` entries under `^global(tenant_id, prefix...)` in sorted order.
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
        if limit == 0 {
            return Ok(Vec::new());
        }
        let table = self.read_table()?;
        let mut out = Vec::new();
        for entry in table.range(start.as_slice()..).map_err(storage_err)? {
            if out.len() >= limit {
                break;
            }
            let (k, v) = entry.map_err(storage_err)?;
            if !k.value().starts_with(&start) {
                break;
            }
            out.push((
                GlobalKey::decode_tail(k.value(), start.len()),
                v.value().to_vec(),
            ));
        }
        Ok(out)
    }

    /// MUMPS `$ORDER`: return the next distinct subscript under `prefix` strictly after `after`.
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
            Some(prev) if prev.is_empty() || prev.as_bytes().contains(&0) => {
                return Err(FastDbError::InvalidKey(
                    "cursor subscript must be non-empty without NUL",
                ));
            }
            Some(prev) => [&base[..], prev.as_bytes(), &[1]].concat(),
            None => base.clone(),
        };
        let table = self.read_table()?;
        for entry in table.range(seek.as_slice()..).map_err(storage_err)? {
            let (k, _) = entry.map_err(storage_err)?;
            if !k.value().starts_with(&base) {
                return Ok(None);
            }
            if let Some(sub) = GlobalKey::decode_tail(k.value(), base.len())
                .into_iter()
                .next()
            {
                return Ok(Some(sub));
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use uuid::Uuid;

    use crate::{FastDbError, GlobalKey};

    use super::{GlobalOp, GlobalStore, storage_err};

    #[test]
    fn prefix_scan_order_and_batch_enforce_isolation() -> Result<(), FastDbError> {
        let dir = tempfile::tempdir().map_err(storage_err)?;
        let disk = GlobalStore::open(dir.path().join("globals.redb"))?;
        let store = GlobalStore::in_memory()?;
        let (t1, t2) = (Uuid::from_u128(10), Uuid::from_u128(20));
        let gk = |t, s: &[&str]| GlobalKey::new(t, "MBBLK", s);
        let (kp, k1, k2, k3, ko) = (
            gk(t1, &["INDX"])?,
            gk(t1, &["INDX", "LKSM", "p1"])?,
            gk(t1, &["INDX", "LKSM", "p2"])?,
            gk(t1, &["INDX", "LKSM2", "p3"])?,
            gk(t2, &["INDX", "LKSM", "p9"])?,
        );
        disk.set(&k1, b"disk")?;
        assert_eq!(disk.get(&k1)?, Some(b"disk".to_vec()));
        let set = |key| GlobalOp::Set {
            key,
            value: b"1".to_vec(),
        };
        store.write_batch(&[set(kp), set(k1.clone()), set(k2.clone()), set(k3), set(ko)])?;
        assert_eq!(store.get(&k1)?, Some(b"1".to_vec()));
        let scan = |n| store.prefix_scan(t1, "MBBLK", &["INDX", "LKSM"], n);
        assert_eq!(scan(0)?.len(), 0);
        assert_eq!(scan(10)?.len(), 2);
        let ord = |after| store.next_subscript(t1, "MBBLK", &["INDX"], after);
        let s1 = ord(None)?;
        assert_eq!(s1.as_deref(), Some("LKSM"));
        let s2 = ord(s1.as_deref())?;
        assert_eq!(s2.as_deref(), Some("LKSM2"));
        assert_eq!(ord(s2.as_deref())?, None);
        store.delete(&k2)?;
        assert_eq!(scan(10)?.len(), 1);
        Ok(())
    }
}
