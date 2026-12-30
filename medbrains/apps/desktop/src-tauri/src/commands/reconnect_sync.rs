//! Reconnect cloud sync (Option 1 compressed backup push + Option 2 FIFO outbox replay).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use medbrains_desktop_sync::{
    BackoffPolicy, HttpSyncTransport, SyncEndpoint, SyncEngine, SyncReport,
};
use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, Url};
use tauri_plugin_store::StoreExt;

use super::livedb_sync::{self, LIVE_SYNC_URL_KEY};
use super::local_backups::{
    DEFAULT_BACKUP_INTERVAL_MINS, backups_dir, is_backup_due, list_backups_in_dir,
    maybe_run_timed_local_backup, now_secs, stored_interval_mins,
};
use super::outbox_store::FileOutboxStore;
use super::server::{self, STORE_FILE};
use super::{standalone, sync};

const OUTBOX_BATCH_LIMIT: usize = 64;
const AUTO_BACKUP_MIN_INTERVAL_SECS: u64 = 3_600;
const RECONNECT_POLL_SECS: u64 = 60;
const UPLOAD_TIMEOUT_SECS: u64 = 120;

/// Live reconnect sync & timed safety-backup status for the header pill and Server menu.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct ReconnectSyncStatus {
    pub(crate) live_sync_url: Option<String>,
    pub(crate) online: bool,
    pub(crate) syncing: bool,
    pub(crate) pending_outbox: usize,
    pub(crate) needs_review: usize,
    pub(crate) last_outbox_pushed_at: Option<u64>,
    pub(crate) last_backup_pushed_at: Option<u64>,
    pub(crate) last_local_backup_at: Option<u64>,
    pub(crate) backup_interval_mins: u64,
    pub(crate) next_local_backup_at: Option<u64>,
    pub(crate) last_error: Option<String>,
}

impl Default for ReconnectSyncStatus {
    /// Initializes status with the default 60-minute timed safety backup cadence.
    fn default() -> Self {
        Self {
            live_sync_url: None,
            online: false,
            syncing: false,
            pending_outbox: 0,
            needs_review: 0,
            last_outbox_pushed_at: None,
            last_backup_pushed_at: None,
            last_local_backup_at: None,
            backup_interval_mins: DEFAULT_BACKUP_INTERVAL_MINS,
            next_local_backup_at: None,
            last_error: None,
        }
    }
}

/// Shared in-memory reconnect state (session token stays strictly in RAM, never disk).
#[derive(Debug, Default)]
pub(crate) struct ReconnectSyncState {
    pub(crate) inner: Mutex<InnerSyncState>,
}

#[derive(Debug, Default)]
pub(crate) struct InnerSyncState {
    pub(crate) status: ReconnectSyncStatus,
    pub(crate) session_token: Option<String>,
}

/// Stores an in-memory session JWT for background reconnect sync (never written to disk).
pub(crate) fn set_runtime_token<R: Runtime>(app: &AppHandle<R>, token: Option<String>) {
    if let Ok(mut guard) = app.state::<ReconnectSyncState>().inner.lock() {
        guard.session_token = token;
    }
}

/// Resolves the outbox file path under `standalone/outbox.json`.
fn outbox_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(standalone::standalone_data_dir(app)?.join("outbox.json"))
}

/// Reads the persisted hospital live-sync URL from the desktop store, if linked.
fn stored_live_sync_url<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(LIVE_SYNC_URL_KEY))
        .and_then(|v| v.as_str().map(str::to_owned))
}

/// Uploads a validated `PGDMP` backup file to `POST <origin>/api/admin/standalone-snapshot`.
pub(crate) async fn upload_backup_dump(
    origin: &Url,
    token: &str,
    dump_path: &Path,
) -> Result<usize, String> {
    let bytes = fs::read(dump_path).map_err(|e| format!("Could not read local backup: {e}"))?;
    livedb_sync::validate_pg_dump_bytes(&bytes)?;
    let endpoint = livedb_sync::snapshot_endpoint(origin)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(UPLOAD_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let resp = client
        .post(endpoint)
        .bearer_auth(token)
        .header("Content-Type", "application/octet-stream")
        .body(bytes.clone())
        .send()
        .await
        .map_err(|e| format!("Could not upload clinic backup: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "Cloud backup upload refused (HTTP {}).",
            resp.status().as_u16()
        ));
    }
    Ok(bytes.len())
}

/// Replays pending FIFO outbox writes and uploads a throttled cloud backup while online.
async fn push_online_changes<R: Runtime>(
    app: &AppHandle<R>,
    origin: &Url,
    jwt: &str,
    store: &mut FileOutboxStore,
    last_backup: Option<u64>,
    force_backup: bool,
) -> (Option<u64>, Option<u64>, Option<String>) {
    let (mut last_outbox, mut last_backup_out, mut last_error) = (None, last_backup, None);
    if let Ok(ep) = SyncEndpoint::parse(origin.as_str().trim_end_matches('/'))
        && let Ok(tx) = HttpSyncTransport::new(ep, jwt)
    {
        match SyncEngine::new(tx, BackoffPolicy::default())
            .sync_once(store, OUTBOX_BATCH_LIMIT)
            .await
        {
            Ok(SyncReport { pushed, .. }) if pushed > 0 => last_outbox = Some(now_secs()),
            Ok(_) => {}
            Err(e) => last_error = Some(e.to_string()),
        }
    }
    let now = now_secs();
    if force_backup || is_backup_due(last_backup, now, AUTO_BACKUP_MIN_INTERVAL_SECS) {
        let kind = if force_backup { "manual" } else { "scheduled" };
        match sync::run_local_backup_named(app, kind) {
            Ok(dump) => match upload_backup_dump(origin, jwt, &dump).await {
                Ok(_) => last_backup_out = Some(now),
                Err(e) => last_error = Some(e),
            },
            Err(e) => last_error = Some(e),
        }
    }
    (last_outbox, last_backup_out, last_error)
}

/// Runs one background safety-backup + reconnect-sync cycle.
pub(crate) async fn run_reconnect_cycle<R: Runtime>(
    app: &AppHandle<R>,
    force_backup: bool,
) -> Result<ReconnectSyncStatus, String> {
    let interval_mins = stored_interval_mins(app);
    let live_url = stored_live_sync_url(app);
    let mut store = FileOutboxStore::open(outbox_path(app)?).map_err(|e| e.to_string())?;
    let (token, prev_cloud, prev_local) =
        app.state::<ReconnectSyncState>()
            .inner
            .lock()
            .map_or((None, None, None), |g| {
                (
                    g.session_token.clone(),
                    g.status.last_backup_pushed_at,
                    g.status.last_local_backup_at,
                )
            });
    let (last_local, local_err) = maybe_run_timed_local_backup(app, prev_local, interval_mins);
    let (online, last_outbox, last_cloud, cloud_err) = if let Some(ref raw) = live_url {
        let origin = server::parse_server(raw).map_err(|e| e.to_string())?;
        let is_up = server::check_health_url(&origin).await.is_ok();
        match (is_up, token.as_deref()) {
            (true, Some(jwt)) => {
                let (o, c, e) =
                    push_online_changes(app, &origin, jwt, &mut store, prev_cloud, force_backup)
                        .await;
                (true, o, c, e)
            }
            _ => (is_up, None, prev_cloud, None),
        }
    } else {
        (false, None, prev_cloud, None)
    };
    let (pending_outbox, needs_review) = store.counts();
    let status = ReconnectSyncStatus {
        live_sync_url: live_url,
        online,
        syncing: false,
        pending_outbox,
        needs_review,
        last_outbox_pushed_at: last_outbox,
        last_backup_pushed_at: last_cloud,
        last_local_backup_at: last_local,
        backup_interval_mins: interval_mins,
        next_local_backup_at: last_local.map(|t| t + interval_mins * 60),
        last_error: cloud_err.or(local_err),
    };
    if let Ok(mut guard) = app.state::<ReconnectSyncState>().inner.lock() {
        guard.status = status.clone();
    }
    Ok(status)
}

/// Spawns the bounded background timed-backup + reconnect watcher in standalone mode.
pub(crate) fn spawn_reconnect_watcher(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(RECONNECT_POLL_SECS)).await;
            if standalone::is_standalone_mode(&app) {
                let _ = run_reconnect_cycle(&app, false).await;
            }
        }
    });
}

/// Returns current offline/online sync status, timed backup schedule, and pending outbox counts.
#[tauri::command]
#[allow(clippy::needless_pass_by_value, reason = "Tauri injects AppHandle")]
pub(crate) fn desktop_reconnect_sync_status<R: Runtime>(
    app: AppHandle<R>,
) -> Result<ReconnectSyncStatus, String> {
    let store = FileOutboxStore::open(outbox_path(&app)?).map_err(|e| e.to_string())?;
    let (pending, review) = store.counts();
    let interval_mins = stored_interval_mins(&app);
    let mut status = app
        .state::<ReconnectSyncState>()
        .inner
        .lock()
        .map(|g| g.status.clone())
        .unwrap_or_default();
    status.pending_outbox = pending;
    status.needs_review = review;
    status.backup_interval_mins = interval_mins;
    if status.last_local_backup_at.is_none()
        && let Ok(dir) = backups_dir(&app)
        && let Some(latest) = list_backups_in_dir(&dir, 1).into_iter().next()
    {
        status.last_local_backup_at = Some(latest.modified_at_secs);
    }
    status.next_local_backup_at = status.last_local_backup_at.map(|t| t + interval_mins * 60);
    if status.live_sync_url.is_none() {
        status.live_sync_url = stored_live_sync_url(&app);
    }
    Ok(status)
}

/// Durably queues an offline write in `standalone/outbox.json` for automatic replay on reconnect.
#[tauri::command]
#[allow(clippy::needless_pass_by_value, reason = "Tauri injects AppHandle")]
pub(crate) fn desktop_enqueue_offline_write<R: Runtime>(
    app: AppHandle<R>,
    method: String,
    path: String,
    payload_json: String,
) -> Result<usize, String> {
    let mut store = FileOutboxStore::open(outbox_path(&app)?).map_err(|e| e.to_string())?;
    store
        .enqueue(method, path, payload_json)
        .map_err(|e| e.to_string())?;
    Ok(store.counts().0)
}

/// Immediately replays pending offline writes and uploads a fresh clinic DB backup to the cloud.
#[tauri::command]
pub(crate) async fn desktop_sync_push_now<R: Runtime>(
    app: AppHandle<R>,
) -> Result<ReconnectSyncStatus, String> {
    run_reconnect_cycle(&app, true).await
}
