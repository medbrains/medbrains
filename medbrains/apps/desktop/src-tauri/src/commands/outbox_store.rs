//! Durable JSON-backed FIFO outbox store (`standalone/outbox.json`) for desktop offline writes.

use std::fs;
use std::path::PathBuf;

use medbrains_desktop_sync::{OutboxItem, OutboxStore, SyncError};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const OUTBOX_MAX_ITEMS: usize = 10_000;

/// Single persisted entry inside `standalone/outbox.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub(crate) struct StoredOutboxEntry {
    pub(crate) item: OutboxItem,
    pub(crate) status: String,
    pub(crate) last_error: Option<String>,
}

/// Atomic JSON-backed durable FIFO outbox store under `standalone/outbox.json`.
#[derive(Debug)]
pub(crate) struct FileOutboxStore {
    path: PathBuf,
    entries: Vec<StoredOutboxEntry>,
}

impl FileOutboxStore {
    /// Loads the durable outbox file from `path`, creating an empty queue if absent.
    pub(crate) fn open(path: PathBuf) -> Result<Self, SyncError> {
        let entries = if path.is_file() {
            let raw = fs::read_to_string(&path).map_err(|e| SyncError::Store(e.to_string()))?;
            serde_json::from_str(&raw).map_err(|e| SyncError::Store(e.to_string()))?
        } else {
            Vec::new()
        };
        Ok(Self { path, entries })
    }

    /// Persists the current outbox atomically via a `.part` temp file rename.
    fn flush(&self) -> Result<(), SyncError> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| SyncError::Store(e.to_string()))?;
        }
        let body = serde_json::to_string_pretty(&self.entries)
            .map_err(|e| SyncError::Store(e.to_string()))?;
        let part = self.path.with_extension("json.part");
        fs::write(&part, body).map_err(|e| SyncError::Store(e.to_string()))?;
        fs::rename(&part, &self.path).map_err(|e| SyncError::Store(e.to_string()))
    }

    /// Appends one idempotent offline write to the bounded FIFO outbox queue.
    pub(crate) fn enqueue(
        &mut self,
        method: String,
        path: String,
        payload_json: String,
    ) -> Result<OutboxItem, SyncError> {
        if self.entries.len() >= OUTBOX_MAX_ITEMS {
            return Err(SyncError::Store("Offline outbox queue is full.".to_owned()));
        }
        let next_id = self.entries.iter().map(|e| e.item.id).max().unwrap_or(0) + 1;
        let item = OutboxItem {
            id: next_id,
            idempotency_key: Uuid::new_v4(),
            method,
            path,
            payload_json,
            attempts: 0,
        };
        self.entries.push(StoredOutboxEntry {
            item: item.clone(),
            status: "pending".to_owned(),
            last_error: None,
        });
        self.flush()?;
        Ok(item)
    }

    /// Counts pending and needs-review entries for status reporting.
    pub(crate) fn counts(&self) -> (usize, usize) {
        let pending = self
            .entries
            .iter()
            .filter(|e| e.status == "pending")
            .count();
        let review = self
            .entries
            .iter()
            .filter(|e| e.status == "needs_review")
            .count();
        (pending, review)
    }
}

impl OutboxStore for FileOutboxStore {
    /// Loads up to `limit` pending outbox entries in strict FIFO order.
    fn pending_batch(&mut self, limit: usize) -> Result<Vec<OutboxItem>, SyncError> {
        Ok(self
            .entries
            .iter()
            .filter(|e| e.status == "pending")
            .take(limit)
            .map(|e| e.item.clone())
            .collect())
    }

    /// Removes a synced item from the local outbox queue.
    fn mark_synced(&mut self, id: i64) -> Result<(), SyncError> {
        self.entries.retain(|e| e.item.id != id);
        self.flush()
    }

    /// Records a retryable failure and increments the item's attempt counter.
    fn mark_retry(&mut self, id: i64, err: &str) -> Result<(), SyncError> {
        if let Some(entry) = self.entries.iter_mut().find(|e| e.item.id == id) {
            entry.item.attempts = entry.item.attempts.saturating_add(1);
            entry.last_error = Some(err.to_owned());
        }
        self.flush()
    }

    /// Moves a permanently rejected item to `needs_review` so clinical data is never dropped.
    fn mark_needs_review(&mut self, id: i64, err: &str) -> Result<(), SyncError> {
        if let Some(entry) = self.entries.iter_mut().find(|e| e.item.id == id) {
            entry.status = "needs_review".to_owned();
            entry.last_error = Some(err.to_owned());
        }
        self.flush()
    }

    /// Wipes the outbox file immediately upon device revocation.
    fn wipe_on_revocation(&mut self) -> Result<(), SyncError> {
        self.entries.clear();
        if self.path.is_file() {
            fs::remove_file(&self.path).map_err(|e| SyncError::Store(e.to_string()))?;
        }
        Ok(())
    }
}
