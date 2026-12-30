#![cfg(test)]
//! Unit tests for timed local safety backups, pruning, classification, and reconnect schedule.

use std::fs;
use std::path::PathBuf;

use uuid::Uuid;

use super::local_backups::{
    clamp_backup_interval_mins, classify_backup_kind, is_backup_due, list_backups_in_dir,
    prune_local_backups,
};

/// Builds a unique temporary test folder path.
fn temp_dir(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!("mb-reconnect-{label}-{}", Uuid::new_v4()))
}

/// Verifies backup interval clamping keeps custom clinic schedules within 15..=240 minutes.
#[test]
fn clamps_custom_backup_intervals_to_safe_bounds() {
    assert_eq!(clamp_backup_interval_mins(1), 15);
    assert_eq!(clamp_backup_interval_mins(30), 30);
    assert_eq!(clamp_backup_interval_mins(60), 60);
    assert_eq!(clamp_backup_interval_mins(999), 240);
}

/// Verifies timed backup due check triggers when never run or when interval elapses.
#[test]
fn checks_when_timed_backup_is_due() {
    assert!(is_backup_due(None, 10_000, 1_800));
    assert!(!is_backup_due(Some(9_000), 10_000, 1_800));
    assert!(is_backup_due(Some(8_000), 10_000, 1_800));
}

/// Verifies local backup filenames classify into scheduled, `pre_sync`, and manual kinds.
#[test]
fn classifies_local_backup_kinds() {
    assert_eq!(
        classify_backup_kind("medbrains-scheduled-1700.dump"),
        "scheduled"
    );
    assert_eq!(
        classify_backup_kind("medbrains-presync-1700.dump"),
        "pre_sync"
    );
    assert_eq!(classify_backup_kind("medbrains-manual-1700.dump"), "manual");
}

/// Verifies local backup listing ignores non-dump files and pruning keeps bounded history.
#[test]
fn lists_and_prunes_local_backups_cleanly() -> Result<(), std::io::Error> {
    let dir = temp_dir("prune");
    fs::create_dir_all(&dir)?;
    fs::write(dir.join("notes.txt"), b"ignore")?;
    fs::write(dir.join("medbrains-scheduled-1.dump"), b"PGDMP1")?;
    fs::write(dir.join("medbrains-manual-2.dump"), b"PGDMP2")?;
    fs::write(dir.join("medbrains-presync-3.dump"), b"PGDMP3")?;
    assert_eq!(list_backups_in_dir(&dir, 10).len(), 3);
    prune_local_backups(&dir, 2);
    assert_eq!(list_backups_in_dir(&dir, 10).len(), 2);
    let _ = fs::remove_dir_all(&dir);
    Ok(())
}
