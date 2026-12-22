//! Authenticated database snapshot export for standalone offline clinic seeding
//! and daily morning sync (`GET /api/admin/standalone-snapshot`).

use std::sync::LazyLock;
use std::time::Duration;

use axum::Extension;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use medbrains_core::permissions;
use medbrains_kernel::require_permission;
use medbrains_server_core::{error::AppError, middleware::auth::Claims};
use tokio::process::Command;
use tokio::sync::Semaphore;

const PGDMP_MAGIC: &[u8] = b"PGDMP";
const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(90);
const ALLOWED_ROLES: &[&str] = &["super_admin", "hospital_admin"];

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
pub(crate) fn build_pg_dump_args() -> [&'static str; 4] {
    [
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--no-comments",
    ]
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
    let db_url = std::env::var("DATABASE_URL")
        .map_err(|_| AppError::Internal("DATABASE_URL is not configured.".to_owned()))?;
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

#[cfg(test)]
mod tests {
    use super::{build_pg_dump_args, require_snapshot_admin_role, verify_pgdmp_output};

    /// Verifies only super_admin and hospital_admin roles pass the snapshot role gate.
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

    /// Verifies pg_dump runs in custom format without owner or privilege grants.
    #[test]
    fn builds_portable_pg_dump_flags() {
        let args = build_pg_dump_args();
        assert!(args.contains(&"--format=custom"));
        assert!(args.contains(&"--no-owner"));
        assert!(args.contains(&"--no-privileges"));
    }
}
