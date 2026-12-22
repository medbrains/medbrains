/// Generates the Tauri context and an `allow-<command>` permission for every
/// app command, so capabilities can grant each one by name. Without the
/// manifest a remote page could not be granted a command one at a time.
fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let commands = tauri_build::AppManifest::new().commands(&[
        "desktop_server_read_code",
        "desktop_server_connect",
        "desktop_server_forget",
        "desktop_print_window",
        "desktop_standalone_status",
        "desktop_standalone_start",
        "desktop_sync_now",
        "desktop_morning_sync_status",
        "desktop_seed_from_live_db",
        "desktop_live_sync_progress",
        "desktop_reconnect_sync_status",
        "desktop_set_backup_interval",
        "desktop_list_local_backups",
        "desktop_run_local_backup",
        "desktop_enqueue_offline_write",
        "desktop_sync_push_now",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))?;
    Ok(())
}
