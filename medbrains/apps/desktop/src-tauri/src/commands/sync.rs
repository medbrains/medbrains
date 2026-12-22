//! Manual daily clinic backup and optional remote HTTPS sync for standalone mode.
//!
//! Clinics work 100% offline all day; when ready each evening, the user clicks
//! "Sync / Backup Now…" to write a local compressed PostgreSQL backup (which can
//! also be copied to USB) and optionally verify/sync with a remote HTTPS server.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

use super::server;
use super::standalone;

/// Outcome of a manual daily clinic backup and optional remote sync.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct SyncSummary {
    pub(crate) backup_file: String,
    pub(crate) remote_synced: bool,
    pub(crate) message: String,
}

/// Builds a deterministic backup filename under `data_dir/backups` for a backup kind.
pub(crate) fn backup_path_for_kind(data_dir: &Path, kind: &str, unix_secs: u64) -> PathBuf {
    data_dir
        .join("backups")
        .join(format!("medbrains-{kind}-{unix_secs}.dump"))
}

/// Runs a local compressed `pg_dump` backup tagged with `kind` (`manual`, `scheduled`, `presync`).
pub(crate) fn run_local_backup_named<R: Runtime>(
    app: &AppHandle<R>,
    kind: &str,
) -> Result<PathBuf, String> {
    let pg_port = standalone::active_pg_port(app)
        .ok_or("Offline clinic mode is not running on this computer.")?;
    let data_dir = standalone::standalone_data_dir(app)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let out = backup_path_for_kind(&data_dir, kind, now);
    if let Some(parent) = out.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create backups folder: {e}"))?;
    }
    let res_dir = app.path().resource_dir().ok();
    let pg_dump = standalone::resolve_pg_tool(res_dir.as_deref(), "pg_dump");
    let (port_str, out_str) = (pg_port.to_string(), out.display().to_string());
    let args = [
        "-h",
        "127.0.0.1",
        "-p",
        &port_str,
        "-U",
        "postgres",
        "-F",
        "c",
        "-f",
        &out_str,
        "postgres",
    ];
    standalone::run_quiet(&pg_dump, &args, "Local clinic database backup failed")?;
    Ok(out)
}

/// Runs a local compressed `pg_dump` backup for the active standalone clinic DB.
pub(crate) fn run_local_backup<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    run_local_backup_named(app, "clinic")
}

/// Creates a local clinic backup and optionally checks reachability of a remote HTTPS server.
#[tauri::command]
pub(crate) async fn desktop_sync_now<R: Runtime>(
    app: AppHandle<R>,
    remote_url: Option<String>,
) -> Result<SyncSummary, String> {
    let backup = run_local_backup(&app)?;
    let backup_file = backup.display().to_string();
    let trimmed = remote_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let Some(raw_remote) = trimmed else {
        return Ok(SyncSummary {
            backup_file: backup_file.clone(),
            remote_synced: false,
            message: format!("Local clinic backup saved to {backup_file}."),
        });
    };
    let origin = server::parse_server(raw_remote).map_err(|e| e.to_string())?;
    match server::check_health_url(&origin).await {
        Ok(()) => Ok(SyncSummary {
            backup_file,
            remote_synced: true,
            message: format!(
                "Backup saved and verified connectivity with {}.",
                server::display(&origin)
            ),
        }),
        Err(error) => Ok(SyncSummary {
            backup_file,
            remote_synced: false,
            message: format!("Local backup saved, but remote server was unreachable ({error})."),
        }),
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::backup_path_for_kind;

    /// Verifies deterministic timestamped backup path formatting under `backups/`.
    #[test]
    fn builds_timestamped_backup_path_under_backups_dir() {
        let path = backup_path_for_kind(Path::new("/tmp/rishi"), "clinic", 1_766_000_000);
        assert_eq!(
            path,
            Path::new("/tmp/rishi/backups/medbrains-clinic-1766000000.dump")
        );
    }
}
