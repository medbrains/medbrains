//! Custom-interval local safety backups, retention pruning, and OS notifications.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_store::StoreExt;

use super::reconnect_sync::{
    ReconnectSyncState, ReconnectSyncStatus, desktop_reconnect_sync_status,
};
use super::server::STORE_FILE;
use super::{standalone, sync};

/// Maximum number of local `.dump` backups retained in `standalone/backups/`.
pub(crate) const MAX_LOCAL_BACKUPS: usize = 24;
/// Maximum number of local backups returned to the UI table.
pub(crate) const MAX_LISTED_BACKUPS: usize = 50;
/// Store key persisting the clinic's custom timed safety-backup interval (minutes).
pub(crate) const BACKUP_INTERVAL_MINS_KEY: &str = "standalone_backup_interval_mins";
/// Default timed local safety backup cadence (60 minutes).
pub(crate) const DEFAULT_BACKUP_INTERVAL_MINS: u64 = 60;

/// Metadata for a single local `.dump` backup file under `standalone/backups/`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct LocalBackupEntry {
    pub(crate) filename: String,
    pub(crate) size_bytes: u64,
    pub(crate) modified_at_secs: u64,
    pub(crate) kind: String,
}

/// Clamps custom backup interval to a safe clinic range (15..=240 minutes).
pub(crate) fn clamp_backup_interval_mins(mins: u64) -> u64 {
    mins.clamp(15, 240)
}

/// Returns true when enough time has elapsed to run the next timed backup.
pub(crate) const fn is_backup_due(last_at: Option<u64>, now_secs: u64, interval_secs: u64) -> bool {
    match last_at {
        None => true,
        Some(prev) => now_secs.saturating_sub(prev) >= interval_secs,
    }
}

/// Infers backup trigger kind (`scheduled`, `pre_sync`, or `manual`) from its filename.
pub(crate) fn classify_backup_kind(filename: &str) -> &'static str {
    if filename.contains("scheduled") {
        "scheduled"
    } else if filename.contains("presync") || filename.contains("pre-sync") {
        "pre_sync"
    } else {
        "manual"
    }
}

/// Current Unix epoch seconds.
pub(crate) fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Resolves the local backups folder under `standalone/backups`.
pub(crate) fn backups_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(standalone::standalone_data_dir(app)?.join("backups"))
}

/// Reads the persisted backup interval (minutes) from `settings.json`.
pub(crate) fn stored_interval_mins<R: Runtime>(app: &AppHandle<R>) -> u64 {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(BACKUP_INTERVAL_MINS_KEY))
        .and_then(|v| v.as_u64())
        .map_or(DEFAULT_BACKUP_INTERVAL_MINS, clamp_backup_interval_mins)
}

/// Lists `.dump` files in `dir`, newest first, bounded to `limit` entries.
pub(crate) fn list_backups_in_dir(dir: &Path, limit: usize) -> Vec<LocalBackupEntry> {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut entries: Vec<LocalBackupEntry> = read_dir
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if path.extension().and_then(|x| x.to_str()) != Some("dump") {
                return None;
            }
            let meta = entry.metadata().ok()?;
            let filename = path.file_name()?.to_string_lossy().into_owned();
            let modified_at_secs = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            let kind = classify_backup_kind(&filename).to_owned();
            Some(LocalBackupEntry {
                filename,
                size_bytes: meta.len(),
                modified_at_secs,
                kind,
            })
        })
        .collect();
    entries.sort_by_key(|a| std::cmp::Reverse(a.modified_at_secs));
    entries.truncate(limit);
    entries
}

/// Prunes oldest `.dump` files in `dir` so disk usage stays bounded to `keep` backups.
pub(crate) fn prune_local_backups(dir: &Path, keep: usize) {
    let mut entries = list_backups_in_dir(dir, usize::MAX);
    if entries.len() <= keep {
        return;
    }
    for stale in entries.drain(keep..) {
        let _ = fs::remove_file(dir.join(stale.filename));
    }
}

/// Takes a timed local safety backup when due, pruning old dumps and notifying the operator.
pub(crate) fn maybe_run_timed_local_backup<R: Runtime>(
    app: &AppHandle<R>,
    last_local: Option<u64>,
    interval_mins: u64,
) -> (Option<u64>, Option<String>) {
    let now = now_secs();
    if !is_backup_due(last_local, now, interval_mins * 60) {
        return (last_local, None);
    }
    match sync::run_local_backup_named(app, "scheduled") {
        Ok(path) => {
            if let Ok(dir) = backups_dir(app) {
                prune_local_backups(&dir, MAX_LOCAL_BACKUPS);
            }
            let name = path
                .file_name()
                .map_or_else(String::new, |n| n.to_string_lossy().into_owned());
            let _ = app
                .notification()
                .builder()
                .title("MedBrains safety backup saved")
                .body(format!("Saved {name} on this computer."))
                .show();
            (Some(now), None)
        }
        Err(err) => {
            let _ = app
                .notification()
                .builder()
                .title("MedBrains safety backup failed")
                .body(&err)
                .show();
            (last_local, Some(err))
        }
    }
}

/// Updates the clinic's custom timed local safety backup interval (15..=240 minutes).
#[tauri::command]
#[allow(clippy::needless_pass_by_value, reason = "Tauri injects AppHandle")]
pub(crate) fn desktop_set_backup_interval<R: Runtime>(
    app: AppHandle<R>,
    interval_mins: u64,
) -> Result<ReconnectSyncStatus, String> {
    let clamped = clamp_backup_interval_mins(interval_mins);
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    store.set(BACKUP_INTERVAL_MINS_KEY, serde_json::json!(clamped));
    store.save().map_err(|e| e.to_string())?;
    desktop_reconnect_sync_status(app)
}

/// Lists recent local safety backup files in `standalone/backups/`, newest first.
#[tauri::command]
#[allow(clippy::needless_pass_by_value, reason = "Tauri injects AppHandle")]
pub(crate) fn desktop_list_local_backups<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Vec<LocalBackupEntry>, String> {
    Ok(list_backups_in_dir(&backups_dir(&app)?, MAX_LISTED_BACKUPS))
}

/// Immediately creates a manual local safety backup on this PC (works 100% offline).
#[tauri::command]
#[allow(clippy::needless_pass_by_value, reason = "Tauri injects AppHandle")]
pub(crate) fn desktop_run_local_backup<R: Runtime>(
    app: AppHandle<R>,
) -> Result<LocalBackupEntry, String> {
    let path = sync::run_local_backup_named(&app, "manual")?;
    let dir = backups_dir(&app)?;
    prune_local_backups(&dir, MAX_LOCAL_BACKUPS);
    let now = now_secs();
    let size_bytes = fs::metadata(&path).map_or(0, |m| m.len());
    let filename = path
        .file_name()
        .map_or_else(String::new, |n| n.to_string_lossy().into_owned());
    if let Ok(mut guard) = app.state::<ReconnectSyncState>().inner.lock() {
        guard.status.last_local_backup_at = Some(now);
        guard.status.last_error = None;
    }
    Ok(LocalBackupEntry {
        filename,
        size_bytes,
        modified_at_secs: now,
        kind: "manual".to_owned(),
    })
}
