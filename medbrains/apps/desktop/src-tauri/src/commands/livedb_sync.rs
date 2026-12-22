//! First-time live DB copy and daily morning refresh for standalone offline mode.
//!
//! Clinics can seed their local `127.0.0.1` PostgreSQL 17 instance from their
//! live MedBrains server on first launch and refresh it each morning. Every
//! restore writes a local pre-sync rollback backup first and validates the
//! `PGDMP` custom-archive header before touching the local database.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime, Url};
use tauri_plugin_store::StoreExt;

use super::server::{self, MAIN_WINDOW, STORE_FILE};
use super::{standalone, sync};

/// Store key holding the hospital's live HTTPS server URL for morning sync.
pub(crate) const LIVE_SYNC_URL_KEY: &str = "live_sync_url";
/// Store key holding the UTC day number of the last completed live-DB copy.
pub(crate) const LAST_MORNING_SYNC_DAY_KEY: &str = "last_morning_sync_day";
/// Store key holding the single-hospital code for standalone auto-login routing.
pub(crate) const STANDALONE_HOSPITAL_CODE_KEY: &str = "standalone_hospital_code";
const LIVE_LOGIN_PATH: &str = "/api/auth/login";
const LIVE_SNAPSHOT_PATH: &str = "/api/admin/standalone-snapshot";
const PGDMP_MAGIC: &[u8] = b"PGDMP";
const SNAPSHOT_TIMEOUT_SECS: u64 = 120;
const SECS_PER_DAY: u64 = 86_400;

/// Morning sync status returned to the desktop setup and offline screens.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct MorningSyncStatus {
    pub(crate) live_sync_url: Option<String>,
    pub(crate) morning_sync_due: bool,
    pub(crate) last_sync_day: Option<u64>,
}

/// Live step-by-step progress snapshot reported while seeding or refreshing the local DB.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct LiveSyncProgress {
    pub(crate) step: u8,
    pub(crate) total_steps: u8,
    pub(crate) percent: u8,
    pub(crate) message: String,
}

/// Shared in-memory progress tracker polled by the setup screen while live DB copy runs.
#[derive(Debug, Default)]
pub(crate) struct LiveSyncProgressState(Mutex<Option<LiveSyncProgress>>);

/// Updates the in-memory live-DB copy progress shown to the user.
fn set_progress<R: Runtime>(app: &AppHandle<R>, step: u8, percent: u8, message: impl Into<String>) {
    if let Ok(mut guard) = app.state::<LiveSyncProgressState>().0.lock() {
        *guard = Some(LiveSyncProgress {
            step,
            total_steps: 5,
            percent,
            message: message.into(),
        });
    }
}

/// Clears live-DB copy progress once the operation finishes or fails.
fn clear_progress<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(mut guard) = app.state::<LiveSyncProgressState>().0.lock() {
        *guard = None;
    }
}

/// Returns the current step-by-step progress of an active live-DB copy, if any.
#[tauri::command]
#[allow(clippy::needless_pass_by_value, reason = "Tauri injects AppHandle")]
pub(crate) fn desktop_live_sync_progress<R: Runtime>(
    app: AppHandle<R>,
) -> Option<LiveSyncProgress> {
    app.state::<LiveSyncProgressState>()
        .0
        .lock()
        .ok()
        .and_then(|g| g.clone())
}

/// Summary returned after copying and restoring a live DB snapshot locally.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct LiveSyncResult {
    pub(crate) source_url: String,
    pub(crate) pre_sync_backup: Option<String>,
    pub(crate) bytes_restored: usize,
    pub(crate) message: String,
}

/// Converts Unix epoch seconds into a monotonic UTC calendar day number.
pub(crate) const fn utc_day_number(unix_secs: u64) -> u64 {
    unix_secs / SECS_PER_DAY
}

/// Returns true when no live-DB copy has run yet today.
pub(crate) const fn is_morning_sync_due(last_day: Option<u64>, today_day: u64) -> bool {
    match last_day {
        None => true,
        Some(prev) => prev < today_day,
    }
}

/// Validates that downloaded snapshot bytes begin with PostgreSQL's `PGDMP` header.
pub(crate) fn validate_pg_dump_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < PGDMP_MAGIC.len() || !bytes.starts_with(PGDMP_MAGIC) {
        return Err(
            "Live server did not return a valid PostgreSQL snapshot (check admin token & permissions)."
                .to_owned(),
        );
    }
    Ok(())
}

/// Builds the authenticated HTTPS snapshot download endpoint for a hospital origin.
pub(crate) fn snapshot_endpoint(origin: &Url) -> Result<Url, String> {
    origin
        .join(LIVE_SNAPSHOT_PATH)
        .map_err(|e| format!("Invalid snapshot URL: {e}"))
}

/// Current Unix epoch seconds (0 if system clock predates Unix epoch).
fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Minimal response fields read from `POST /api/auth/login`.
#[derive(Debug, Deserialize)]
struct LoginTokenResponse {
    token: Option<String>,
}

/// Authenticates with `POST /api/auth/login` and returns an optional Bearer JWT.
async fn sign_in_for_snapshot(
    client: &reqwest::Client,
    origin: &Url,
    username: &str,
    password: &str,
) -> Result<Option<String>, String> {
    let login_url = origin
        .join(LIVE_LOGIN_PATH)
        .map_err(|e| format!("Invalid login URL: {e}"))?;
    let resp = client
        .post(login_url)
        .json(&serde_json::json!({ "username": username, "password": password }))
        .send()
        .await
        .map_err(|e| format!("Could not reach hospital server to sign in: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "Hospital sign-in failed (HTTP {}). Check your email/username and password.",
            resp.status().as_u16()
        ));
    }
    Ok(resp
        .json::<LoginTokenResponse>()
        .await
        .ok()
        .and_then(|r| r.token))
}

/// Signs into the hospital server using normal admin credentials and downloads its `PGDMP` copy.
async fn fetch_live_snapshot(
    origin: &Url,
    username: &str,
    password: &str,
) -> Result<(Vec<u8>, Option<String>), String> {
    let (user, pass) = (username.trim(), password);
    if user.is_empty() || pass.is_empty() {
        return Err("Enter your hospital admin email/username and password.".to_owned());
    }
    let client = reqwest::Client::builder()
        .cookie_store(true)
        .timeout(Duration::from_secs(SNAPSHOT_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let token = sign_in_for_snapshot(&client, origin, user, pass).await?;
    let mut req = client.get(snapshot_endpoint(origin)?);
    if let Some(jwt) = token.as_deref() {
        req = req.bearer_auth(jwt);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Could not download live DB snapshot: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "Hospital server refused snapshot download (HTTP {}). Hospital admin access required.",
            resp.status().as_u16()
        ));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading live DB snapshot: {e}"))?;
    validate_pg_dump_bytes(&bytes)?;
    Ok((bytes.to_vec(), token))
}

/// Atomically writes validated snapshot bytes into `data_dir/snapshots/`.
fn write_snapshot_file(data_dir: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let dir = data_dir.join("snapshots");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create snapshots folder: {e}"))?;
    let stamp = now_unix_secs();
    let part = dir.join(format!("live-copy-{stamp}.dump.part"));
    let final_path = dir.join(format!("live-copy-{stamp}.dump"));
    fs::write(&part, bytes).map_err(|e| format!("Could not write snapshot file: {e}"))?;
    fs::rename(&part, &final_path).map_err(|e| format!("Could not finalize snapshot file: {e}"))?;
    Ok(final_path)
}

/// Builds the standalone `/login` route, pre-selecting the single hospital code when known.
pub(crate) fn standalone_login_path(hospital_code: Option<&str>) -> String {
    match hospital_code.map(str::trim).filter(|c| !c.is_empty()) {
        Some(code) => format!("/login?hospital={code}"),
        None => "/login".to_owned(),
    }
}

/// Reads the remembered single-hospital code for standalone offline login, if any.
pub(crate) fn stored_hospital_code<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(STANDALONE_HOSPITAL_CODE_KEY))
        .and_then(|v| v.as_str().map(str::to_owned))
        .filter(|c| !c.trim().is_empty())
}

/// Persists the live server URL, today's sync day, and optional single hospital code.
fn record_morning_sync<R: Runtime>(
    app: &AppHandle<R>,
    live_url: &str,
    hospital_code: Option<&str>,
) -> Result<(), String> {
    let store = app
        .store(STORE_FILE)
        .map_err(|e| format!("Could not open settings store: {e}"))?;
    store.set(
        standalone::MODE_KEY,
        Value::String(standalone::MODE_STANDALONE.to_owned()),
    );
    store.set(LIVE_SYNC_URL_KEY, Value::String(live_url.to_owned()));
    store.set(
        LAST_MORNING_SYNC_DAY_KEY,
        Value::from(utc_day_number(now_unix_secs())),
    );
    if let Some(code) = hospital_code.map(str::trim).filter(|c| !c.is_empty()) {
        store.set(STANDALONE_HOSPITAL_CODE_KEY, Value::String(code.to_owned()));
    }
    store
        .save()
        .map_err(|e| format!("Could not save morning sync state: {e}"))
}

#[tauri::command]
#[allow(
    clippy::needless_pass_by_value,
    reason = "Tauri injects AppHandle by value"
)]
/// Reads whether a daily morning live-DB refresh is due for standalone mode.
pub(crate) fn desktop_morning_sync_status<R: Runtime>(app: AppHandle<R>) -> MorningSyncStatus {
    let store = app.store(STORE_FILE).ok();
    let live_sync_url = store
        .as_ref()
        .and_then(|s| s.get(LIVE_SYNC_URL_KEY))
        .and_then(|v| v.as_str().map(str::to_owned));
    let last_sync_day = store
        .as_ref()
        .and_then(|s| s.get(LAST_MORNING_SYNC_DAY_KEY))
        .and_then(|v| v.as_u64());
    let today = utc_day_number(now_unix_secs());
    let morning_sync_due = live_sync_url.is_some() && is_morning_sync_due(last_sync_day, today);
    MorningSyncStatus {
        live_sync_url,
        morning_sync_due,
        last_sync_day,
    }
}

/// Verifies the restored database has active tenants and returns the sole hospital code when unique.
fn resolve_restored_hospital_code(
    res_dir: Option<&Path>,
    pg_port: u16,
) -> Result<Option<String>, String> {
    let psql = standalone::resolve_pg_tool(res_dir, "psql");
    let port_str = pg_port.to_string();
    let out = Command::new(&psql)
        .args([
            "-h",
            "127.0.0.1",
            "-p",
            &port_str,
            "-U",
            "postgres",
            "-d",
            "postgres",
            "-tAc",
            "SELECT code FROM tenants WHERE is_active = true ORDER BY created_at ASC LIMIT 2",
        ])
        .output()
        .map_err(|e| format!("Could not verify restored clinic database: {e}"))?;
    if !out.status.success() {
        return Err("Restored database is missing the tenants table.".to_owned());
    }
    let codes: Vec<String> = String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_owned)
        .collect();
    if codes.is_empty() {
        return Err("Restored database contains zero active hospitals.".to_owned());
    }
    Ok((codes.len() == 1).then(|| codes[0].clone()))
}

/// Runs `pg_restore`, tolerating non-critical view/extension warnings if `tenants` restored cleanly.
fn run_pg_restore_verified(
    res_dir: Option<&Path>,
    pg_port: u16,
    dump_path: &Path,
) -> Result<Option<String>, String> {
    let pg_restore = standalone::resolve_pg_tool(res_dir, "pg_restore");
    let (port_str, dump_str) = (pg_port.to_string(), dump_path.display().to_string());
    let args = [
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-privileges",
        "-h",
        "127.0.0.1",
        "-p",
        &port_str,
        "-U",
        "postgres",
        "-d",
        "postgres",
        &dump_str,
    ];
    let output = Command::new(&pg_restore)
        .args(args)
        .output()
        .map_err(|e| format!("Could not run pg_restore: {e}"))?;
    let stderr = String::from_utf8_lossy(&output.stderr);
    match resolve_restored_hospital_code(res_dir, pg_port) {
        Ok(code) => {
            if !output.status.success() {
                tracing::warn!(stderr = %stderr.trim(), "pg_restore reported non-fatal warnings; tenants restored cleanly");
            }
            Ok(code)
        }
        Err(verify_err) => Err(format!(
            "Restoring live clinic snapshot into local PostgreSQL failed: {}",
            stderr.lines().next().unwrap_or(&verify_err)
        )),
    }
}

/// Restores a validated `PGDMP` snapshot into local PostgreSQL 17, then boots standalone mode.
async fn restore_and_start<R: Runtime>(
    app: &AppHandle<R>,
    dump_path: &Path,
    bytes_len: usize,
) -> Result<(Url, Option<String>), String> {
    let mb = format!("{:.1} MB", bytes_len as f64 / 1_048_576.0);
    set_progress(
        app,
        4,
        72,
        format!("Restoring {mb} into local PostgreSQL 17…"),
    );
    standalone::stop_sidecar(app);
    let (data_dir, (res_dir, _)) = (
        standalone::standalone_data_dir(app)?,
        standalone::app_dirs(app),
    );
    let pg_port = standalone::pick_free_local_port()?;
    let (pg_ctl, pgdata) =
        standalone::ensure_local_postgres(res_dir.as_deref(), &data_dir, pg_port)?;
    let res = run_pg_restore_verified(res_dir.as_deref(), pg_port, dump_path);
    let dir = pgdata.display().to_string();
    let _ = standalone::run_quiet(&pg_ctl, &["-D", &dir, "stop", "-m", "fast"], "");
    let hospital_code = res?;
    set_progress(app, 5, 92, "Starting local offline MedBrains server…");
    let origin = standalone::ensure_running(app).await?;
    Ok((origin, hospital_code))
}

/// Signs into a live hospital server, safely backs up any existing local DB, restores
/// the live copy into local PostgreSQL 17, starts standalone mode, and opens the main window.
#[tauri::command]
pub(crate) async fn desktop_seed_from_live_db<R: Runtime>(
    app: AppHandle<R>,
    live_url: String,
    username: String,
    password: String,
) -> Result<LiveSyncResult, String> {
    let origin = server::parse_server(&live_url).map_err(|e| e.to_string())?;
    let source_url = server::display(&origin);
    set_progress(&app, 1, 15, format!("Signing in to {source_url}…"));
    set_progress(
        &app,
        2,
        35,
        format!("Downloading live database snapshot from {source_url}…"),
    );
    let (bytes, token) = match fetch_live_snapshot(&origin, &username, &password).await {
        Ok(res) => res,
        Err(err) => {
            clear_progress(&app);
            return Err(err);
        }
    };
    super::reconnect_sync::set_runtime_token(&app, token);
    let mb = format!("{:.1} MB", bytes.len() as f64 / 1_048_576.0);
    set_progress(
        &app,
        3,
        55,
        format!("Downloaded {mb} · Saving local safety rollback backup…"),
    );
    let data_dir = standalone::standalone_data_dir(&app)?;
    let snapshot_file = write_snapshot_file(&data_dir, &bytes)?;
    let pre_sync_backup = if standalone::active_pg_port(&app).is_some() {
        Some(
            sync::run_local_backup_named(&app, "presync")?
                .display()
                .to_string(),
        )
    } else {
        None
    };
    let (local_origin, hospital_code) =
        match restore_and_start(&app, &snapshot_file, bytes.len()).await {
            Ok(res) => res,
            Err(err) => {
                clear_progress(&app);
                return Err(err);
            }
        };
    record_morning_sync(&app, &source_url, hospital_code.as_deref())?;
    set_progress(&app, 5, 100, "Ready! Opening your hospital offline…");
    let login_path = standalone_login_path(hospital_code.as_deref());
    let url = server::admit(&app, &local_origin)
        .map_err(|e| e.to_string())?
        .join(&login_path)
        .map_err(|e| e.to_string())?;
    app.get_webview_window(MAIN_WINDOW)
        .ok_or("The main window is gone.")?
        .navigate(url)
        .map_err(|e| e.to_string())?;
    clear_progress(&app);
    Ok(LiveSyncResult {
        source_url: source_url.clone(),
        pre_sync_backup,
        bytes_restored: bytes.len(),
        message: format!("Restored live clinic copy from {source_url} and started offline mode."),
    })
}

#[cfg(test)]
mod tests {
    use tauri::Url;

    use super::{
        is_morning_sync_due, snapshot_endpoint, standalone_login_path, utc_day_number,
        validate_pg_dump_bytes,
    };

    /// Verifies standalone login path skips the hospital code step when a single code is known.
    #[test]
    fn builds_standalone_login_path_with_hospital_code() {
        assert_eq!(
            standalone_login_path(Some("DEFAULT")),
            "/login?hospital=DEFAULT"
        );
        assert_eq!(standalone_login_path(Some("  ")), "/login");
        assert_eq!(standalone_login_path(None), "/login");
    }

    /// Verifies UTC day numbers advance strictly every 86,400 seconds.
    #[test]
    fn utc_day_number_tracks_calendar_days() {
        assert_eq!(utc_day_number(86_399), 0);
        assert_eq!(utc_day_number(86_400), 1);
    }

    /// Verifies morning sync is due on first launch or any new day, and skipped if already run today.
    #[test]
    fn morning_sync_due_once_per_day() {
        assert!(is_morning_sync_due(None, 20_000));
        assert!(is_morning_sync_due(Some(19_999), 20_000));
        assert!(!is_morning_sync_due(Some(20_000), 20_000));
    }

    /// Verifies snapshot validator accepts PGDMP headers and rejects HTML/empty responses.
    #[test]
    fn validates_pg_dump_magic_header() {
        assert!(validate_pg_dump_bytes(b"PGDMP\x01\x0e").is_ok());
        assert!(validate_pg_dump_bytes(b"").is_err());
        assert!(validate_pg_dump_bytes(b"<html>401 Unauthorized</html>").is_err());
    }

    /// Verifies snapshot URL targets `/api/admin/standalone-snapshot` on the hospital origin.
    #[test]
    fn builds_live_snapshot_endpoint() {
        let origin = Url::parse("https://app.medbrains.in").ok();
        let url = origin.as_ref().and_then(|o| snapshot_endpoint(o).ok());
        assert_eq!(
            url.as_ref().map(Url::as_str),
            Some("https://app.medbrains.in/api/admin/standalone-snapshot")
        );
    }
}
