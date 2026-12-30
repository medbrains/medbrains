//! Authenticated database snapshot export for standalone offline clinic seeding
//! and daily morning sync (`GET /api/admin/standalone-snapshot`).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use chrono::{DateTime, Utc};
use medbrains_core::permissions;
use medbrains_kernel::require_permission;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use serde::Serialize;
use tokio::process::Command;
use tokio::sync::Semaphore;
use uuid::Uuid;

const PGDMP_MAGIC: &[u8] = b"PGDMP";
const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(90);
const ALLOWED_ROLES: &[&str] = &["super_admin", "hospital_admin"];
/// Maximum accepted standalone cloud backup upload size (256 MiB).
pub(crate) const MAX_UPLOAD_BYTES: usize = 256 * 1024 * 1024;
const MAX_STORED_BACKUPS_PER_TENANT: usize = 24;
const DEFAULT_BACKUP_DIR: &str = "/var/lib/medbrains/backups";

/// Response returned after storing an uploaded standalone clinic backup snapshot.
#[derive(Debug, Serialize)]
pub struct UploadedSnapshotResponse {
    pub backup_name: String,
    pub size_bytes: usize,
    pub recorded_at: DateTime<Utc>,
}

/// Limits concurrent `pg_dump` exports to one at a time so live traffic stays unaffected.
static SNAPSHOT_GATE: LazyLock<Semaphore> = LazyLock::new(|| Semaphore::new(1));

/// Ensures only hospital-level administrators may export a full standalone DB snapshot.
pub(crate) fn require_snapshot_admin_role(role: &str) -> Result<(), AppError> {
    if ALLOWED_ROLES.contains(&role) {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// Validates that `pg_dump` produced a non-empty PostgreSQL custom-format archive (`PGDMP`).
pub(crate) fn verify_pgdmp_output(bytes: &[u8]) -> Result<(), AppError> {
    if bytes.len() < PGDMP_MAGIC.len() || !bytes.starts_with(PGDMP_MAGIC) {
        return Err(AppError::Internal(
            "Snapshot export did not produce a valid PGDMP archive.".to_owned(),
        ));
    }
    Ok(())
}

/// Builds deterministic, privilege-stripped `pg_dump` CLI arguments for offline seeding.
pub(crate) const fn build_pg_dump_args() -> [&'static str; 4] {
    [
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--no-comments",
    ]
}

/// Selects the PostgreSQL URL for `pg_dump`, preferring `STANDALONE_SNAPSHOT_DATABASE_URL`,
/// then `MIGRATION_DATABASE_URL` (schema owner with full table read), then `DATABASE_URL`.
pub(crate) fn select_snapshot_database_url(
    snapshot_url: Option<&str>,
    migration_url: Option<&str>,
    runtime_url: Option<&str>,
) -> Result<String, AppError> {
    [snapshot_url, migration_url, runtime_url]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or_else(|| AppError::Internal("DATABASE_URL is not configured.".to_owned()))
}

/// Runs `pg_dump` against the configured database URL within a strict timeout.
async fn run_pg_dump(database_url: &str) -> Result<Vec<u8>, AppError> {
    let mut cmd = Command::new("pg_dump");
    cmd.args(build_pg_dump_args())
        .arg("--dbname")
        .arg(database_url);
    let output = tokio::time::timeout(SNAPSHOT_TIMEOUT, cmd.output())
        .await
        .map_err(|_| AppError::ServiceUnavailable("Snapshot export timed out.".to_owned()))?
        .map_err(|e| AppError::ServiceUnavailable(format!("pg_dump unavailable on server: {e}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        tracing::warn!(stderr = %stderr.trim(), "standalone snapshot pg_dump failed");
        return Err(AppError::Internal(
            "Database snapshot export exited with an error.".to_owned(),
        ));
    }
    verify_pgdmp_output(&output.stdout)?;
    Ok(output.stdout)
}

/// `GET /api/admin/standalone-snapshot` — streams a compressed `PGDMP` snapshot for
/// standalone desktop first-time seeding and daily morning live-DB refresh.
pub async fn download_standalone_snapshot(
    Extension(claims): Extension<Claims>,
) -> Result<Response, AppError> {
    require_permission(&claims, permissions::admin::system_state::VIEW)?;
    require_snapshot_admin_role(&claims.role)?;
    let _permit = SNAPSHOT_GATE.try_acquire().map_err(|_| {
        AppError::ServiceUnavailable("Another standalone snapshot export is in progress.".into())
    })?;
    let snap = std::env::var("STANDALONE_SNAPSHOT_DATABASE_URL").ok();
    let mig = std::env::var("MIGRATION_DATABASE_URL").ok();
    let run = std::env::var("DATABASE_URL").ok();
    let db_url = select_snapshot_database_url(snap.as_deref(), mig.as_deref(), run.as_deref())?;
    let bytes = run_pg_dump(&db_url).await?;
    tracing::info!(
        tenant_id = %claims.tenant_id,
        user_id = %claims.sub,
        bytes = bytes.len(),
        "exported standalone offline clinic DB snapshot"
    );
    let headers = [
        (
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/octet-stream"),
        ),
        (
            header::CONTENT_DISPOSITION,
            HeaderValue::from_static("attachment; filename=\"medbrains-standalone-snapshot.dump\""),
        ),
        (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    ];
    Ok((StatusCode::OK, headers, bytes).into_response())
}

/// Resolves the per-tenant directory where uploaded standalone backups are stored.
pub(crate) fn resolve_backup_dir(tenant_id: Uuid) -> PathBuf {
    let base = std::env::var("MEDBRAINS_BACKUP_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_BACKUP_DIR.to_owned());
    PathBuf::from(base)
        .join("standalone")
        .join(tenant_id.to_string())
}

/// Prunes oldest `.dump` archives in `dir` so at most `keep` files remain.
pub(crate) fn prune_old_backups(dir: &Path, keep: usize) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    let mut dumps: Vec<PathBuf> = read_dir
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("dump"))
        .collect();
    dumps.sort();
    let excess = dumps.len().saturating_sub(keep);
    for old in dumps.into_iter().take(excess) {
        let _ = fs::remove_file(old);
    }
}

/// Validates and atomically writes a `PGDMP` backup upload, keeping only the latest `keep` dumps.
pub(crate) fn save_snapshot_bytes(
    dir: &Path,
    bytes: &[u8],
    stamp: &str,
    keep: usize,
) -> Result<(String, PathBuf), AppError> {
    if bytes.len() > MAX_UPLOAD_BYTES {
        return Err(AppError::BadRequest(
            "Standalone backup exceeds maximum allowed size (256 MiB).".to_owned(),
        ));
    }
    verify_pgdmp_output(bytes)?;
    fs::create_dir_all(dir)
        .map_err(|e| AppError::Internal(format!("Could not prepare backup directory: {e}")))?;
    let name = format!("standalone-{stamp}.dump");
    let final_path = dir.join(&name);
    let part_path = dir.join(format!("{name}.part"));
    fs::write(&part_path, bytes)
        .map_err(|e| AppError::Internal(format!("Could not write backup file: {e}")))?;
    fs::rename(&part_path, &final_path)
        .map_err(|e| AppError::Internal(format!("Could not finalize backup file: {e}")))?;
    prune_old_backups(dir, keep);
    Ok((name, final_path))
}

/// Records an uploaded standalone backup in `backup_history` so Admin → Database Backups lists it.
async fn record_backup_history(
    state: &AppState,
    permit: &medbrains_kernel::Permit,
    backup_name: &str,
    file_path: &Path,
    size_bytes: usize,
) -> Result<(), AppError> {
    let mut tx = medbrains_kernel::tenant_tx(&state.db, permit).await?;
    let size_i64 = i64::try_from(size_bytes).unwrap_or(i64::MAX);
    sqlx::query(
        // allow-raw-sql: records tenant's uploaded standalone backup in backup_history
        "INSERT INTO backup_history (tenant_id, backup_type, backup_name, file_path, \
             file_size_bytes, status, started_at, completed_at, retention_days, expires_at) \
         VALUES ($1, 'standalone_desktop', $2, $3, $4, 'completed', now(), now(), 30, \
             now() + make_interval(days => 30))",
    )
    .bind(permit.tenant_id())
    .bind(backup_name)
    .bind(file_path.to_string_lossy().as_ref())
    .bind(size_i64)
    .execute(&mut *tx)
    .await?;
    let _ = crate::backup_alert_emails::queue_backup_alert_emails(
        &mut tx,
        permit.tenant_id(),
        backup_name,
        size_bytes,
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// `POST /api/admin/standalone-snapshot` — stores a validated `PGDMP` backup pushed by
/// an offline standalone desktop clinic and logs it in `backup_history`.
pub async fn upload_standalone_snapshot(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    body: Bytes,
) -> Result<Json<UploadedSnapshotResponse>, AppError> {
    let permit =
        medbrains_kernel::authz::permit(&claims, permissions::admin::system_state::MANAGE)?;
    require_snapshot_admin_role(&claims.role)?;
    let _permit = SNAPSHOT_GATE.try_acquire().map_err(|_| {
        AppError::ServiceUnavailable("Another standalone snapshot operation is in progress.".into())
    })?;
    let now = Utc::now();
    let stamp = now.format("%Y%m%d-%H%M%S").to_string();
    let dir = resolve_backup_dir(permit.tenant_id());
    let (backup_name, final_path) =
        save_snapshot_bytes(&dir, &body, &stamp, MAX_STORED_BACKUPS_PER_TENANT)?;
    record_backup_history(&state, &permit, &backup_name, &final_path, body.len()).await?;
    tracing::info!(
        tenant_id = %claims.tenant_id,
        user_id = %claims.sub,
        bytes = body.len(),
        backup = %backup_name,
        "stored uploaded standalone desktop DB backup"
    );
    Ok(Json(UploadedSnapshotResponse {
        backup_name,
        size_bytes: body.len(),
        recorded_at: now,
    }))
}

#[cfg(test)]
mod tests {
    use super::{
        build_pg_dump_args, require_snapshot_admin_role, save_snapshot_bytes,
        select_snapshot_database_url, verify_pgdmp_output,
    };

    /// Verifies snapshot export prefers owner URLs so least-privilege runtime roles never fail `pg_dump`.
    #[test]
    fn prefers_snapshot_then_migration_then_runtime_db_url() {
        assert_eq!(
            select_snapshot_database_url(
                Some("postgres://snap"),
                Some("postgres://mig"),
                Some("postgres://app")
            )
            .ok()
            .as_deref(),
            Some("postgres://snap")
        );
        assert_eq!(
            select_snapshot_database_url(None, Some("postgres://mig"), Some("postgres://app"))
                .ok()
                .as_deref(),
            Some("postgres://mig")
        );
        assert_eq!(
            select_snapshot_database_url(Some("  "), None, Some("postgres://app"))
                .ok()
                .as_deref(),
            Some("postgres://app")
        );
        assert!(select_snapshot_database_url(None, None, None).is_err());
    }

    /// Verifies only `super_admin` and `hospital_admin` roles pass the snapshot role gate.
    #[test]
    fn allows_only_hospital_and_super_admins() {
        assert!(require_snapshot_admin_role("super_admin").is_ok());
        assert!(require_snapshot_admin_role("hospital_admin").is_ok());
        assert!(require_snapshot_admin_role("doctor").is_err());
        assert!(require_snapshot_admin_role("receptionist").is_err());
    }

    /// Verifies PGDMP archive header validation accepts dumps and rejects invalid payloads.
    #[test]
    fn validates_pgdmp_magic_header() {
        assert!(verify_pgdmp_output(b"PGDMP\x01\x0e").is_ok());
        assert!(verify_pgdmp_output(b"").is_err());
        assert!(verify_pgdmp_output(b"not a dump").is_err());
    }

    /// Verifies `pg_dump` runs in custom format without owner or privilege grants.
    #[test]
    fn builds_portable_pg_dump_flags() {
        let args = build_pg_dump_args();
        assert!(args.contains(&"--format=custom"));
        assert!(args.contains(&"--no-owner"));
        assert!(args.contains(&"--no-privileges"));
    }

    /// Verifies uploaded backups write atomically, reject bad payloads, and prune old dumps.
    #[test]
    fn saves_valid_pgdmp_and_prunes_excess_backups() {
        let dir = std::env::temp_dir().join(format!("mb-snap-test-{}", uuid::Uuid::new_v4()));
        assert!(save_snapshot_bytes(&dir, b"bad", "20260101-010000", 2).is_err());
        assert!(save_snapshot_bytes(&dir, b"PGDMP1", "20260101-010000", 2).is_ok());
        assert!(save_snapshot_bytes(&dir, b"PGDMP2", "20260101-020000", 2).is_ok());
        let saved = save_snapshot_bytes(&dir, b"PGDMP3", "20260101-030000", 2);
        assert!(saved.is_ok());
        assert!(!dir.join("standalone-20260101-010000.dump").exists());
        assert!(dir.join("standalone-20260101-020000.dump").exists());
        assert!(dir.join("standalone-20260101-030000.dump").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
