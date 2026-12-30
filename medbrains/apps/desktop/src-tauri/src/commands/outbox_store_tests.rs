#![cfg(test)]

use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

use medbrains_desktop_sync::{OutboxStore, SyncError};

use super::outbox_store::FileOutboxStore;

/// Creates a unique temp file path for isolated outbox tests.
fn temp_outbox_path(tag: &str) -> std::path::PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("mb-outbox-{tag}-{nanos}.json"))
}

/// Verifies durable FIFO enqueue, retry increment, needs_review retention, and sync removal.
#[test]
fn file_outbox_persists_fifo_and_handles_outcomes() -> Result<(), SyncError> {
    let path = temp_outbox_path("fifo");
    let mut store = FileOutboxStore::open(path.clone())?;
    let a = store.enqueue("POST".into(), "/api/patients".into(), "{}".into())?;
    let b = store.enqueue("POST".into(), "/api/opd/visits".into(), "{}".into())?;
    assert_eq!(store.counts(), (2, 0));

    let mut reloaded = FileOutboxStore::open(path.clone())?;
    let batch = reloaded.pending_batch(10)?;
    assert_eq!(batch.len(), 2);
    assert_eq!(batch.first().map(|i| i.id), Some(a.id));

    reloaded.mark_retry(a.id, "timeout")?;
    reloaded.mark_synced(a.id)?;
    reloaded.mark_needs_review(b.id, "HTTP 409")?;
    assert_eq!(reloaded.counts(), (0, 1));

    reloaded.wipe_on_revocation()?;
    assert!(!path.exists());
    let _ = fs::remove_file(&path);
    Ok(())
}
