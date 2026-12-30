//! SQLite schema for the device-paired encrypted offline vault.

use rusqlite::Connection;

use crate::VaultError;

/// SQL DDL initializing all encrypted local tables with `WAL` and `secure_delete`.
const SCHEMA_SQL: &str = "
PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
PRAGMA secure_delete = ON; PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS vault_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1), salt BLOB NOT NULL,
    device_id TEXT NOT NULL, tenant_id TEXT NOT NULL, server_origin TEXT NOT NULL,
    key_canary BLOB NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, paired_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cached_patients (
    record_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL DEFAULT '', uhid_idx TEXT NOT NULL, phone_idx TEXT NOT NULL, name_prefix_idx TEXT NOT NULL DEFAULT '',
    ciphertext BLOB NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cached_patients_uhid ON cached_patients (uhid_idx);
CREATE INDEX IF NOT EXISTS idx_cached_patients_phone ON cached_patients (phone_idx);
CREATE TABLE IF NOT EXISTS offline_id_blocks (
    tenant_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, prefix TEXT NOT NULL,
    next_seq INTEGER NOT NULL, max_seq INTEGER NOT NULL, pad_width INTEGER NOT NULL, PRIMARY KEY (tenant_id, kind)
);
CREATE TABLE IF NOT EXISTS sync_outbox (
    mutation_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL DEFAULT '', endpoint TEXT NOT NULL, method TEXT NOT NULL,
    ciphertext BLOB NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_status ON sync_outbox (status, created_at);
CREATE TABLE IF NOT EXISTS offline_audit (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL, ciphertext BLOB NOT NULL, created_at TEXT NOT NULL
);";

/// Applies security pragmas and creates all vault tables idempotently.
pub fn initialize(conn: &Connection) -> Result<(), VaultError> {
    conn.execute_batch(SCHEMA_SQL).map_err(VaultError::Db)
}
