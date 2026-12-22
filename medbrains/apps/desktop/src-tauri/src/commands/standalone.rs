//! Standalone offline clinic launcher strictly bound to `127.0.0.1`.
//!
//! Starts local PostgreSQL 17 and `medbrains-server` inside the OS app-data
//! directory so small clinics operate all day with zero internet access.

use std::fs;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime, Url};
use tauri_plugin_store::StoreExt;

use super::server::{self, MAIN_WINDOW, STORE_FILE};

/// Store key tracking whether the desktop boots into local offline clinic mode.
pub(crate) const MODE_KEY: &str = "mode";
/// Store value indicating local standalone offline clinic mode.
pub(crate) const MODE_STANDALONE: &str = "standalone";
const SERVER_BIN_ENV: &str = "MEDBRAINS_STANDALONE_SERVER_BIN";
const STARTUP_WAIT_ATTEMPTS: usize = 120;
const STARTUP_WAIT_STEP: Duration = Duration::from_millis(500);

/// Holds the Tauri-managed local server process and terminates it cleanly on exit.
#[derive(Debug, Default)]
pub(crate) struct StandaloneRuntime {
    inner: Mutex<Option<ManagedSidecar>>,
}

#[derive(Debug)]
struct ManagedSidecar {
    origin: Url,
    pg_port: u16,
    pg_ctl: PathBuf,
    pgdata: PathBuf,
    server_child: Child,
}

impl Drop for StandaloneRuntime {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.inner.lock()
            && let Some(mut sidecar) = guard.take()
        {
            let _ = sidecar.server_child.kill();
            let _ = sidecar.server_child.wait();
            let dir = sidecar.pgdata.display().to_string();
            let _ = run_quiet(&sidecar.pg_ctl, &["-D", &dir, "stop", "-m", "fast"], "");
        }
    }
}

/// Status reported to the desktop setup screen and offline toolbar.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct StandaloneStatus {
    pub(crate) enabled: bool,
    pub(crate) origin: Option<String>,
    pub(crate) server_binary_found: bool,
    pub(crate) data_dir: String,
}

/// Returns whether the user last configured standalone offline clinic mode.
pub(crate) fn is_standalone_mode<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(MODE_KEY))
        .and_then(|v| v.as_str().map(|m| m == MODE_STANDALONE))
        .unwrap_or(false)
}

/// Returns the active local PostgreSQL port when standalone mode is running.
pub(crate) fn active_pg_port<R: Runtime>(app: &AppHandle<R>) -> Option<u16> {
    app.state::<StandaloneRuntime>()
        .inner
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|s| s.pg_port))
}

/// Picks an unused TCP port bound strictly to IPv4 loopback (`127.0.0.1`).
pub(crate) fn pick_free_local_port() -> Result<u16, String> {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .map_err(|e| format!("Local port error: {e}"))
}

/// Constructs the strict loopback origin (`http://127.0.0.1:{port}`) for the sidecar.
pub(crate) fn local_origin_for_port(port: u16) -> Result<Url, String> {
    if port == 0 {
        return Err("Local server port cannot be zero.".to_owned());
    }
    Url::parse(&format!("http://127.0.0.1:{port}")).map_err(|e| format!("Invalid origin: {e}"))
}

/// Locates the bundled or adjacent `medbrains-server` binary for offline clinic mode.
pub(crate) fn resolve_server_binary(
    resource_dir: Option<&Path>,
    exe_dir: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(p) = std::env::var_os(SERVER_BIN_ENV)
        .map(PathBuf::from)
        .filter(|p| p.is_file())
    {
        return Some(p);
    }
    let name = format!("medbrains-server{}", std::env::consts::EXE_SUFFIX);
    [
        resource_dir.map(|d| d.join("standalone").join(&name)),
        resource_dir.map(|d| d.join("resources").join("standalone").join(&name)),
        resource_dir.map(|d| d.join(&name)),
        exe_dir.map(|d| d.join(&name)),
    ]
    .into_iter()
    .flatten()
    .find(|p| p.is_file())
}

/// Builds environment variables for a 100% local, manual-sync-only clinic server.
pub(crate) fn build_standalone_env(
    data_dir: &Path,
    port: u16,
    pg_port: u16,
    web_dist: Option<&Path>,
) -> Vec<(&'static str, String)> {
    let db_url = format!("postgres://postgres@127.0.0.1:{pg_port}/postgres");
    let mut env = vec![
        ("PORT", port.to_string()),
        ("HOST", "127.0.0.1".to_owned()),
        ("MEDBRAINS_ENV", "development".to_owned()),
        ("DATABASE_URL", db_url.clone()),
        ("MIGRATION_DATABASE_URL", db_url.clone()),
        ("WORKER_DATABASE_URL", db_url),
        ("AUTHZ_BACKEND", "postgres".to_owned()),
        ("MEDBRAINS_STANDALONE_OFFLINE", "true".to_owned()),
        ("OFFLINE_SYNC_MANUAL_ONLY", "true".to_owned()),
        ("MEDBRAINS_DATA_DIR", data_dir.display().to_string()),
    ];
    if let Some(dist) = web_dist {
        env.push(("STATIC_DIR", dist.display().to_string()));
    }
    env
}

/// Locates a PostgreSQL CLI tool (`initdb`, `pg_ctl`, `pg_dump`, `pg_restore`) from resources or `PATH`.
pub(crate) fn resolve_pg_tool(resource_dir: Option<&Path>, tool: &str) -> PathBuf {
    let exe = format!("{tool}{}", std::env::consts::EXE_SUFFIX);
    [
        resource_dir.map(|d| d.join("postgres").join("bin").join(&exe)),
        resource_dir.map(|d| d.join("resources").join("postgres").join("bin").join(&exe)),
        Some(PathBuf::from("/opt/homebrew/opt/postgresql@17/bin").join(&exe)),
    ]
    .into_iter()
    .flatten()
    .find(|p| p.is_file())
    .unwrap_or_else(|| PathBuf::from(exe))
}

/// Runs a child command silently with `LC_ALL=C` (required by PostgreSQL on macOS GUI launches).
pub(crate) fn run_quiet(bin: &Path, args: &[&str], err: &str) -> Result<(), String> {
    let ok = Command::new(bin)
        .env("LC_ALL", "C")
        .args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("{err} ({}): {e}", bin.display()))?
        .success();
    if ok { Ok(()) } else { Err(err.to_owned()) }
}

/// Resolves the app's resource directory and executable parent directory.
pub(crate) fn app_dirs<R: Runtime>(app: &AppHandle<R>) -> (Option<PathBuf>, Option<PathBuf>) {
    let res = app.path().resource_dir().ok();
    let exe = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(Path::to_path_buf));
    (res, exe)
}

/// Initializes and starts the local PostgreSQL 17 cluster in `data_dir/pgdata`.
pub(crate) fn ensure_local_postgres(
    res_dir: Option<&Path>,
    data_dir: &Path,
    pg_port: u16,
) -> Result<(PathBuf, PathBuf), String> {
    let pgdata = data_dir.join("pgdata");
    let dir = pgdata.display().to_string();
    if !pgdata.join("PG_VERSION").is_file() {
        fs::create_dir_all(&pgdata).map_err(|e| format!("DB folder error: {e}"))?;
        let initdb = resolve_pg_tool(res_dir, "initdb");
        let args = [
            "-D",
            &dir,
            "-U",
            "postgres",
            "--auth=trust",
            "--encoding=UTF8",
        ];
        run_quiet(&initdb, &args, "Local PostgreSQL initdb failed")?;
    }
    let pg_ctl = resolve_pg_tool(res_dir, "pg_ctl");
    // Crash-only recovery: stop any orphaned postmaster from a force-quit or power cut
    // before starting cleanly on the newly chosen ephemeral loopback port.
    let _ = run_quiet(&pg_ctl, &["-D", &dir, "stop", "-m", "fast"], "");
    let (opts, log) = (
        format!("-h 127.0.0.1 -p {pg_port}"),
        data_dir.join("postgres.log").display().to_string(),
    );
    run_quiet(
        &pg_ctl,
        &["-D", &dir, "-l", &log, "-o", &opts, "start"],
        "Local PostgreSQL failed to start",
    )?;
    Ok((pg_ctl, pgdata))
}

/// Stops any active local `medbrains-server` and PostgreSQL sidecar cleanly.
pub(crate) fn stop_sidecar<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(mut guard) = app.state::<StandaloneRuntime>().inner.lock()
        && let Some(mut existing) = guard.take()
    {
        let _ = existing.server_child.kill();
        let _ = existing.server_child.wait();
        let dir = existing.pgdata.display().to_string();
        let _ = run_quiet(&existing.pg_ctl, &["-D", &dir, "stop", "-m", "fast"], "");
    }
}

/// Ensures the local offline `medbrains-server` is running and returns its loopback origin.
pub(crate) async fn ensure_running<R: Runtime>(app: &AppHandle<R>) -> Result<Url, String> {
    if let Ok(guard) = app.state::<StandaloneRuntime>().inner.lock()
        && let Some(existing) = guard.as_ref()
    {
        return Ok(existing.origin.clone());
    }
    let (data_dir, (res_dir, exe_dir)) = (standalone_data_dir(app)?, app_dirs(app));
    let server_bin = resolve_server_binary(res_dir.as_deref(), exe_dir.as_deref())
        .ok_or("Offline server binary not bundled. Install the standalone clinic release.")?;
    let (pg_port, port) = (pick_free_local_port()?, pick_free_local_port()?);
    let (pg_ctl, pgdata) = ensure_local_postgres(res_dir.as_deref(), &data_dir, pg_port)?;
    let origin = local_origin_for_port(port)?;
    let web_dist = [
        res_dir.as_deref().map(|d| d.join("web")),
        res_dir.as_deref().map(|d| d.join("resources").join("web")),
    ]
    .into_iter()
    .flatten()
    .find(|p| p.is_dir());
    let mut cmd = Command::new(&server_bin);
    cmd.envs(build_standalone_env(
        &data_dir,
        port,
        pg_port,
        web_dist.as_deref(),
    ));
    let child = cmd
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Server start failed: {e}"))?;
    if let Ok(mut guard) = app.state::<StandaloneRuntime>().inner.lock() {
        *guard = Some(ManagedSidecar {
            origin: origin.clone(),
            pg_port,
            pg_ctl,
            pgdata,
            server_child: child,
        });
    }
    for _ in 0..STARTUP_WAIT_ATTEMPTS {
        if server::check_health_url(&origin).await.is_ok() {
            return Ok(origin);
        }
        tokio::time::sleep(STARTUP_WAIT_STEP).await;
    }
    Err("Local offline server did not become healthy in time.".to_owned())
}

/// Resolves the local standalone data directory under the OS app-data folder.
pub(crate) fn standalone_data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("App data dir error: {e}"))?
        .join("standalone");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create standalone dir: {e}"))?;
    Ok(dir)
}

/// Reads standalone offline clinic status for the setup screen.
#[tauri::command]
#[allow(
    clippy::needless_pass_by_value,
    reason = "Tauri injects AppHandle by value"
)]
pub(crate) fn desktop_standalone_status<R: Runtime>(
    app: AppHandle<R>,
) -> Result<StandaloneStatus, String> {
    let (data_dir, (res_dir, exe_dir)) = (standalone_data_dir(&app)?, app_dirs(&app));
    let origin = app
        .state::<StandaloneRuntime>()
        .inner
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|s| server::display(&s.origin)));
    Ok(StandaloneStatus {
        enabled: is_standalone_mode(&app),
        origin,
        server_binary_found: resolve_server_binary(res_dir.as_deref(), exe_dir.as_deref())
            .is_some(),
        data_dir: data_dir.display().to_string(),
    })
}

/// Starts local 100% offline clinic mode on `127.0.0.1` and opens it in the main window.
#[tauri::command]
pub(crate) async fn desktop_standalone_start<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let origin = ensure_running(&app).await?;
    let store = app
        .store(STORE_FILE)
        .map_err(|e| format!("Could not save mode: {e}"))?;
    store.set(MODE_KEY, Value::String(MODE_STANDALONE.to_owned()));
    store
        .save()
        .map_err(|e| format!("Could not persist mode: {e}"))?;
    let url = server::admit(&app, &origin)
        .map_err(|e| e.to_string())?
        .join("/login")
        .map_err(|e| e.to_string())?;
    app.get_webview_window(MAIN_WINDOW)
        .ok_or("The main window is gone.")?
        .navigate(url)
        .map_err(|e| e.to_string())
}
