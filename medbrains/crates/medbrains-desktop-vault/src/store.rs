//! Encrypted local SQLite CRUD store for patients, sync outbox, offline IDs, and wipe.

use std::fs;
use std::path::Path;

use rusqlite::{
    Connection, OptionalExtension, Params, ToSql, Transaction, TransactionBehavior, params,
};
use uuid::Uuid;

use crate::{OfflineIdBlock, OutboxEntry, PatientRecord, VaultError, VaultKeys, init_schema};

/// Maximum rows returned by bounded offline patient or outbox queries.
const MAX_BATCH: usize = 100;
/// Maximum character length stored for a non-PHI sync error summary.
const MAX_ERROR_CHARS: usize = 256;

/// Unlocked handle to the local AES-256-GCM encrypted SQLite vault.
#[derive(Debug)]
pub struct EncryptedVault {
    conn: Connection,
    keys: VaultKeys,
}

impl EncryptedVault {
    /// Opens or creates a file-backed encrypted vault with `0600` Unix permissions and WAL.
    pub fn open_file(path: &Path, keys: VaultKeys) -> Result<Self, VaultError> {
        if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
        }
        init_schema(&conn)?;
        Ok(Self { conn, keys })
    }

    /// Opens an ephemeral in-memory encrypted vault for tests and transient sessions.
    pub fn open_in_memory(keys: VaultKeys) -> Result<Self, VaultError> {
        let conn = Connection::open_in_memory()?;
        init_schema(&conn)?;
        Ok(Self { conn, keys })
    }

    /// Upserts a patient record with AEAD-sealed payload and HMAC-SHA256 blind indexes.
    pub fn upsert_patient(&self, rec: &PatientRecord) -> Result<(), VaultError> {
        let (rid, tid) = (rec.record_id.to_string(), rec.tenant_id.to_string());
        let ciphertext = self.keys.seal_json(&format!("patient|{tid}|{rid}"), rec)?;
        let uhid_idx = self.keys.blind_index("uhid", &rec.uhid);
        let phone_idx = self.keys.blind_index("phone", &rec.phone);
        let prefix: String = rec.full_name.trim().chars().take(3).collect();
        let name_idx = self.keys.blind_index("name_prefix", &prefix);
        let sql = "INSERT OR REPLACE INTO cached_patients \
                   (record_id, tenant_id, uhid_idx, phone_idx, name_prefix_idx, ciphertext, updated_at) \
                   VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)";
        self.exec(
            sql,
            params![
                rid,
                tid,
                uhid_idx,
                phone_idx,
                name_idx,
                ciphertext,
                rec.updated_at
            ],
        )
    }

    /// Finds cached patients for `tenant_id` matching `uhid` via blind index.
    pub fn find_by_uhid(
        &self,
        tenant_id: Uuid,
        uhid: &str,
    ) -> Result<Vec<PatientRecord>, VaultError> {
        self.query_patients(tenant_id, Some(("uhid", uhid)), MAX_BATCH)
    }

    /// Finds cached patients for `tenant_id` matching `phone` digits via blind index.
    pub fn find_by_phone(
        &self,
        tenant_id: Uuid,
        phone: &str,
    ) -> Result<Vec<PatientRecord>, VaultError> {
        self.query_patients(tenant_id, Some(("phone", phone)), MAX_BATCH)
    }

    /// Lists up to `limit` (capped at 100) most recently updated patients for `tenant_id`.
    pub fn list_recent_patients(
        &self,
        tenant_id: Uuid,
        limit: usize,
    ) -> Result<Vec<PatientRecord>, VaultError> {
        self.query_patients(tenant_id, None, limit)
    }

    /// Encrypts and enqueues an offline clinical mutation in the local sync outbox.
    pub fn enqueue_outbox(&self, entry: &OutboxEntry) -> Result<(), VaultError> {
        let (id, tid) = (entry.id.to_string(), entry.tenant_id.to_string());
        let ct = self.keys.seal_json(&format!("outbox|{tid}|{id}"), entry)?;
        let sql = "INSERT INTO sync_outbox \
                   (mutation_id, tenant_id, endpoint, method, ciphertext, status, attempts, last_error, created_at) \
                   VALUES (?1, ?2, ?3, ?4, ?5, 'pending', 0, NULL, ?6)";
        self.exec(
            sql,
            params![id, tid, entry.endpoint, entry.method, ct, entry.created_at],
        )
    }

    /// Returns up to `limit` (capped at 100) decrypted pending outbox entries in FIFO order.
    pub fn pending_outbox(&self, limit: usize) -> Result<Vec<OutboxEntry>, VaultError> {
        self.outbox_by_status("pending", limit)
    }

    /// Returns up to `limit` (capped at 100) decrypted conflicted outbox entries in FIFO order.
    pub fn conflict_outbox(&self, limit: usize) -> Result<Vec<OutboxEntry>, VaultError> {
        self.outbox_by_status("conflict", limit)
    }

    /// Deletes a synced outbox entry so local encrypted PHI is promptly erased.
    pub fn mark_outbox_synced(&self, id: Uuid) -> Result<(), VaultError> {
        let sql = "DELETE FROM sync_outbox WHERE mutation_id = ?1";
        self.exec(sql, params![id.to_string()])
    }

    /// Records a sync failure, incrementing `attempts` and marking `conflict` when terminal.
    pub fn mark_outbox_failed(
        &self,
        id: Uuid,
        err: &str,
        conflict: bool,
    ) -> Result<(), VaultError> {
        let status = if conflict { "conflict" } else { "pending" };
        let summary: String = err.chars().take(MAX_ERROR_CHARS).collect();
        let sql = "UPDATE sync_outbox SET status = ?1, attempts = attempts + 1, last_error = ?2 \
                   WHERE mutation_id = ?3";
        self.exec(sql, params![status, summary, id.to_string()])
    }

    /// Installs or refreshes a server-assigned offline ID sequence block for a tenant.
    pub fn save_id_block(&self, block: &OfflineIdBlock) -> Result<(), VaultError> {
        let (tid, pad) = (block.tenant_id.to_string(), i64::from(block.pad_width));
        let sql = "INSERT OR REPLACE INTO offline_id_blocks \
                   (tenant_id, kind, prefix, next_seq, max_seq, pad_width) \
                   VALUES (?1, ?2, ?3, ?4, ?5, ?6)";
        self.exec(
            sql,
            params![
                tid,
                block.kind,
                block.prefix,
                block.next_seq,
                block.max_seq,
                pad
            ],
        )
    }

    /// Atomically allocates the next offline ID inside an immediate transaction.
    pub fn allocate_next_id(&self, tenant_id: Uuid, kind: &str) -> Result<String, VaultError> {
        let tx = Transaction::new_unchecked(&self.conn, TransactionBehavior::Immediate)?;
        let tid = tenant_id.to_string();
        let sql = "SELECT prefix, next_seq, max_seq, pad_width \
                   FROM offline_id_blocks WHERE tenant_id = ?1 AND kind = ?2";
        let row: Option<(String, i64, i64, i64)> = tx
            .query_row(sql, params![tid, kind], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })
            .optional()?;
        let Some((prefix, current, max_seq, pad_width)) = row else {
            return Err(VaultError::IdBlockMissing(kind.to_owned()));
        };
        let Some(next) = current.checked_add(1).filter(|_| current <= max_seq) else {
            return Err(VaultError::IdBlockExhausted(kind.to_owned()));
        };
        let upd = "UPDATE offline_id_blocks SET next_seq = ?1 WHERE tenant_id = ?2 AND kind = ?3";
        tx.execute(upd, params![next, tid, kind])?;
        tx.commit()?;
        let width = usize::try_from(pad_width).unwrap_or(0);
        Ok(format!("{prefix}{current:0width$}"))
    }

    /// Securely deletes all local vault tables and runs `VACUUM` for logout or revocation.
    pub fn wipe_all(&self) -> Result<(), VaultError> {
        let sql = "PRAGMA secure_delete = ON; DELETE FROM cached_patients; DELETE FROM sync_outbox; \
                   DELETE FROM offline_id_blocks; DELETE FROM offline_audit; DELETE FROM vault_meta; VACUUM;";
        self.conn.execute_batch(sql).map_err(VaultError::Db)
    }

    /// Executes a single SQL write statement, mapping SQLite errors to `VaultError`.
    fn exec(&self, sql: &str, params: impl Params) -> Result<(), VaultError> {
        self.conn.execute(sql, params)?;
        Ok(())
    }

    /// Executes a bounded tenant-scoped patient query and decrypts each row under AAD.
    fn query_patients(
        &self,
        tenant_id: Uuid,
        by: Option<(&str, &str)>,
        limit: usize,
    ) -> Result<Vec<PatientRecord>, VaultError> {
        let tid = tenant_id.to_string();
        let cap = i64::try_from(limit.min(MAX_BATCH)).unwrap_or(100);
        let idx = by.map(|(domain, raw)| self.keys.blind_index(domain, raw));
        let sql = match by {
            Some(("uhid", _)) => {
                "SELECT record_id, ciphertext FROM cached_patients WHERE tenant_id = ?1 AND uhid_idx = ?2 LIMIT ?3"
            }
            Some(_) => {
                "SELECT record_id, ciphertext FROM cached_patients WHERE tenant_id = ?1 AND phone_idx = ?2 LIMIT ?3"
            }
            None => {
                "SELECT record_id, ciphertext FROM cached_patients WHERE tenant_id = ?1 ORDER BY updated_at DESC, rowid DESC LIMIT ?2"
            }
        };
        let mut stmt = self.conn.prepare(sql)?;
        let bound: &[&dyn ToSql] = match idx.as_ref() {
            Some(key) => &[&tid, key, &cap],
            None => &[&tid, &cap],
        };
        let mut rows = stmt.query(bound)?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            let (rid, ct): (String, Vec<u8>) = (row.get(0)?, row.get(1)?);
            out.push(self.keys.open_json(&format!("patient|{tid}|{rid}"), &ct)?);
        }
        Ok(out)
    }

    /// Reads and decrypts up to `limit` outbox rows matching `status` in FIFO order.
    fn outbox_by_status(&self, status: &str, limit: usize) -> Result<Vec<OutboxEntry>, VaultError> {
        let cap = i64::try_from(limit.min(MAX_BATCH)).unwrap_or(100);
        let sql = "SELECT mutation_id, tenant_id, ciphertext, attempts, last_error \
                   FROM sync_outbox WHERE status = ?1 ORDER BY created_at ASC, rowid ASC LIMIT ?2";
        let mut stmt = self.conn.prepare(sql)?;
        let mut rows = stmt.query(params![status, cap])?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            let (id, tid, ct): (String, String, Vec<u8>) = (row.get(0)?, row.get(1)?, row.get(2)?);
            let mut entry: OutboxEntry = self.keys.open_json(&format!("outbox|{tid}|{id}"), &ct)?;
            (entry.status, entry.attempts, entry.last_error) =
                (status.to_owned(), row.get(3)?, row.get(4)?);
            out.push(entry);
        }
        Ok(out)
    }
}
