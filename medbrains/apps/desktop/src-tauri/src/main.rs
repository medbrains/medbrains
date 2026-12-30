// Prevents additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::time::Duration;
use tauri::menu::{Menu, MenuEvent, MenuItem, Submenu};
use tauri::window::Color;
use tauri::{App, AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, Wry};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;

mod commands;

use commands::livedb_sync::{self, LiveSyncProgressState};
use commands::local_backups;
use commands::reconnect_sync::{self, ReconnectSyncState};
use commands::server::{self, ChosenServer, MAIN_WINDOW, SETUP_PAGE};
use commands::standalone::{self, StandaloneRuntime};
use commands::sync;

/// Seconds to wait after launch before checking GitHub Releases for updates so
/// update TLS/DNS never competes with first interactive paint.
const UPDATE_CHECK_DELAY_SECS: u64 = 15;

/// Neutral dark paper background (`#111315`) matching the default MedBrains
/// dark theme so the native window opens without a white WebView flash.
const WINDOW_BG_DARK: Color = Color(17, 19, 21, 255);

/// The menu item that sends the window back to the setup screen.
const CHANGE_SERVER_MENU_ID: &str = "change-server";
/// The menu item that runs a manual daily local backup / sync.
const SYNC_NOW_MENU_ID: &str = "sync-now";
/// The menu item that shows live offline/online sync status and pending outbox count.
const SYNC_STATUS_MENU_ID: &str = "sync-status";

/// Starts the desktop client: plugins, commands, the menu, the window.
fn main() -> tauri::Result<()> {
    let subscriber = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "medbrains_desktop=info,tauri=info".into()),
        )
        .json()
        .finish();
    tracing::subscriber::set_global_default(subscriber).ok();

    tauri::Builder::default()
        // One running instance per machine — second launch focuses the
        // existing window instead of spawning a duplicate process.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_deep_link::init())
        .manage(ChosenServer::default())
        .manage(StandaloneRuntime::default())
        .manage(ReconnectSyncState::default())
        .manage(LiveSyncProgressState::default())
        .invoke_handler(tauri::generate_handler![
            server::desktop_server_read_code,
            server::desktop_server_connect,
            server::desktop_server_forget,
            server::desktop_print_window,
            standalone::desktop_standalone_status,
            standalone::desktop_standalone_start,
            sync::desktop_sync_now,
            livedb_sync::desktop_morning_sync_status,
            livedb_sync::desktop_seed_from_live_db,
            livedb_sync::desktop_live_sync_progress,
            reconnect_sync::desktop_reconnect_sync_status,
            reconnect_sync::desktop_enqueue_offline_write,
            reconnect_sync::desktop_sync_push_now,
            local_backups::desktop_set_backup_interval,
            local_backups::desktop_list_local_backups,
            local_backups::desktop_run_local_backup,
        ])
        .menu(app_menu)
        .on_menu_event(|app, event| on_menu_event(app, &event))
        .setup(|app| {
            open_main_window(app)?;
            reconnect_sync::spawn_reconnect_watcher(app.handle().clone());
            if !cfg!(debug_assertions) {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(UPDATE_CHECK_DELAY_SECS)).await;
                    if let Err(error) = offer_update(handle).await {
                        tracing::warn!(%error, "update check failed");
                    }
                });
            }
            tracing::info!("medbrains desktop ready");
            Ok(())
        })
        .run(tauri::generate_context!())
}

/// The platform's default menu plus a "Server" menu, so a server that stops
/// answering never leaves the person with no way back to setup.
fn app_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    let sync_status =
        MenuItem::with_id(app, SYNC_STATUS_MENU_ID, "Sync Status…", true, None::<&str>)?;
    let sync_now = MenuItem::with_id(
        app,
        SYNC_NOW_MENU_ID,
        "Sync / Backup Now…",
        true,
        None::<&str>,
    )?;
    let change = MenuItem::with_id(
        app,
        CHANGE_SERVER_MENU_ID,
        "Change hospital server…",
        true,
        None::<&str>,
    )?;
    menu.append(&Submenu::with_items(
        app,
        "Server",
        true,
        &[&sync_status, &sync_now, &change],
    )?)?;
    Ok(menu)
}

/// Handles "Sync Status…", "Sync / Backup Now…" and "Change hospital server…" menu actions.
fn on_menu_event(app: &AppHandle, event: &MenuEvent) {
    if event.id() == SYNC_STATUS_MENU_ID {
        let msg = match reconnect_sync::desktop_reconnect_sync_status(app.clone()) {
            Ok(s) => format!(
                "Server: {}\nStatus: {}\nPending offline writes: {}\nNeeds review: {}",
                s.live_sync_url
                    .as_deref()
                    .unwrap_or("Local-only (not linked)"),
                if s.online { "Online" } else { "Offline" },
                s.pending_outbox,
                s.needs_review
            ),
            Err(e) => e,
        };
        app.dialog().message(msg).title("Sync Status").show(|_| {});
        return;
    }
    if event.id() == SYNC_NOW_MENU_ID {
        let message = match sync::run_local_backup(app) {
            Ok(path) => format!("Local clinic backup saved to:\n{}", path.display()),
            Err(error) => error,
        };
        app.dialog()
            .message(message)
            .title("Daily Sync / Backup")
            .show(|_| {});
        return;
    }
    if event.id() != CHANGE_SERVER_MENU_ID {
        return;
    }
    let handle = app.clone();
    app.dialog()
        .message("MedBrains will restart and ask for the hospital server's address.")
        .title("Change hospital server")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Change".into(),
            "Cancel".into(),
        ))
        .show(move |confirmed| {
            if confirmed && let Err(error) = server::forget(&handle) {
                tracing::warn!(%error, "could not forget the hospital server");
            }
        });
}

/// Open the chosen server's web app, local standalone clinic, or setup screen.
/// Every navigation passes the lock in [`server::may_navigate`].
fn open_main_window(app: &App) -> tauri::Result<()> {
    let handle = app.handle().clone();
    let url = if standalone::is_standalone_mode(&handle) {
        match tauri::async_runtime::block_on(standalone::ensure_running(&handle)) {
            Ok(origin) => {
                let admitted = server::admit(&handle, &origin)?;
                let code = livedb_sync::stored_hospital_code(&handle);
                let login_path = livedb_sync::standalone_login_path(code.as_deref());
                let target = admitted.join(&login_path).unwrap_or(admitted);
                WebviewUrl::External(target)
            }
            Err(error) => {
                tracing::warn!(%error, "standalone server failed to start; opening setup");
                WebviewUrl::App(SETUP_PAGE.into())
            }
        }
    } else {
        match server::configured(&handle) {
            Some(origin) => WebviewUrl::External(server::admit(&handle, &origin)?),
            None => WebviewUrl::App(SETUP_PAGE.into()),
        }
    };
    let lock = handle;
    WebviewWindowBuilder::new(app, MAIN_WINDOW, url)
        .title("MedBrains")
        .background_color(WINDOW_BG_DARK)
        .inner_size(1440.0, 900.0)
        .min_inner_size(1024.0, 720.0)
        .center()
        .visible(true)
        .on_navigation(move |url| {
            let allowed = server::may_navigate(&lock, url);
            if !allowed {
                tracing::warn!(%url, "navigation outside the hospital server blocked");
            }
            allowed
        })
        .build()?;
    Ok(())
}

/// Check GitHub Releases for a signed update and offer to install it. The
/// updater refuses any package not signed by the key in `tauri.conf.json`.
async fn offer_update(app: AppHandle) -> tauri_plugin_updater::Result<()> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    let version = update.version.clone();
    let handle = app.clone();
    app.dialog()
        .message(format!(
            "MedBrains {version} is ready. Install it and restart?"
        ))
        .title("Update available")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Install and restart".into(),
            "Later".into(),
        ))
        .show(move |install| {
            if !install {
                return;
            }
            tauri::async_runtime::spawn(async move {
                match update.download_and_install(|_, _| {}, || {}).await {
                    Ok(()) => handle.restart(),
                    Err(error) => tracing::warn!(%error, "update install failed"),
                }
            });
        });
    Ok(())
}
