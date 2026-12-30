//! Periodic clinical safety snapshot publisher for `MedBrains` OS unattended updates (OS-1a.2).
//!
//! Writes `/run/medbrains/clinical-safety.json` every 15 seconds (inside `MAX_SNAPSHOT_AGE_SECS`
//! = 45s) using one batched read-only `worker_pool` query so `medbrains-os-update tick` never
//! reboots during an active OT surgery, Code Blue, ICU monitor stream, or bedside session. If the
//! database query fails, no snapshot is written so the file ages out and the updater fails closed.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use sqlx::PgPool;
use tokio::task::JoinHandle;

/// Default runtime snapshot path consumed by `medbrains-os-update`.
pub const DEFAULT_SNAPSHOT_PATH: &str = "/run/medbrains/clinical-safety.json";
/// Publish cadence in seconds; short enough to reflect sudden OT/Code Blue starts promptly.
pub const PUBLISH_INTERVAL_SECS: u64 = 15;
const ENV_SNAPSHOT_PATH: &str = "MEDBRAINS_CLINICAL_SAFETY_PATH";

/// JSON payload matching `medbrains_os_update::clinical_guard::ClinicalSafetySnapshot`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ClinicalSafetyPayload {
    /// UNIX epoch seconds when this snapshot was generated.
    pub generated_at_unix: u64,
    /// Active Operating Theatre bookings currently in progress.
    pub active_ot_cases: u32,
    /// Active emergency code activations (Code Blue and hospital emergency codes).
    pub active_code_blue: u32,
    /// Active ICU bedside devices currently attached.
    pub active_icu_monitors: u32,
    /// Active nursing/clinician bedside sessions.
    pub active_clinical_sessions: u32,
}

/// Saturating conversion from PostgreSQL `COUNT(*)` (`i64`) to snapshot counter (`u32`).
#[must_use]
fn clamp_count(value: i64) -> u32 {
    u32::try_from(value.max(0)).unwrap_or(u32::MAX)
}

/// Resolves the snapshot output path from `MEDBRAINS_CLINICAL_SAFETY_PATH` or the OS default.
#[must_use]
fn snapshot_path() -> PathBuf {
    std::env::var(ENV_SNAPSHOT_PATH)
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .map_or_else(|| PathBuf::from(DEFAULT_SNAPSHOT_PATH), PathBuf::from)
}

/// Queries live clinical activity counts across all tenants in one batched round trip.
///
/// Every open row stays counted without a time cutoff so long ICU stays or extended emergency
/// codes never silently fail open; orphaned row cleanup belongs in a separate audited sweeper.
async fn query_clinical_counts(pool: &PgPool) -> Result<ClinicalSafetyPayload, sqlx::Error> {
    let row = sqlx::query!(
        r#"SELECT
            (SELECT COUNT(*) FROM public.ot_bookings
              WHERE status = 'in_progress' AND deleted_at IS NULL) AS "ot!",
            (SELECT COUNT(*) FROM public.er_code_activations
              WHERE deactivated_at IS NULL AND deleted_at IS NULL) AS "code_blue!",
            (SELECT COUNT(*) FROM public.icu_devices
              WHERE is_active = true AND removed_at IS NULL AND deleted_at IS NULL) AS "icu!",
            (SELECT COUNT(*) FROM public.bedside_sessions
              WHERE is_active = true AND ended_at IS NULL AND deleted_at IS NULL) AS "sessions!""#,
    )
    .fetch_one(pool)
    .await?;
    let generated_at_unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    Ok(ClinicalSafetyPayload {
        generated_at_unix,
        active_ot_cases: clamp_count(row.ot),
        active_code_blue: clamp_count(row.code_blue),
        active_icu_monitors: clamp_count(row.icu),
        active_clinical_sessions: clamp_count(row.sessions),
    })
}

/// Atomically writes `payload` as JSON to `path` via a sibling temp file + rename.
///
/// # Errors
/// Returns an I/O or serialization error if writing, syncing, or renaming fails.
pub fn write_snapshot_atomically(
    path: &Path,
    payload: &ClinicalSafetyPayload,
) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("snapshot path has no parent: {}", path.display()))?;
    let bytes = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let tmp = parent.join(format!(".clinical-safety.json.tmp.{}", std::process::id()));
    let mut opts = File::options();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o640);
    }
    let mut file = opts
        .open(&tmp)
        .map_err(|e| format!("{}: {e}", tmp.display()))?;
    if let Err(err) = file.write_all(&bytes).and_then(|()| file.sync_all()) {
        drop(fs::remove_file(&tmp));
        return Err(format!("{}: {err}", tmp.display()));
    }
    drop(file);
    if let Err(err) = fs::rename(&tmp, path) {
        drop(fs::remove_file(&tmp));
        return Err(format!("{} -> {}: {err}", tmp.display(), path.display()));
    }
    Ok(())
}

/// Runs one publish cycle; skips quietly when the OS runtime directory does not exist.
async fn publish_once(pool: &PgPool, path: &Path) {
    if !path.parent().is_some_and(Path::is_dir) {
        return;
    }
    let payload = match query_clinical_counts(pool).await {
        Ok(p) if p.generated_at_unix > 0 => p,
        Ok(_) => {
            tracing::warn!("clinical safety snapshot skipped: host clock before UNIX epoch");
            return;
        }
        Err(error) => {
            tracing::warn!(%error, "clinical safety snapshot query failed; updater will fail closed");
            return;
        }
    };
    let target = path.to_path_buf();
    let written = tokio::task::spawn_blocking(move || write_snapshot_atomically(&target, &payload))
        .await
        .map_err(|e| e.to_string())
        .and_then(|inner| inner);
    if let Err(error) = written {
        tracing::warn!(%error, path = %path.display(), "clinical safety snapshot write failed");
    }
}

/// Spawns the 15-second clinical safety snapshot publisher on the cross-tenant worker pool.
pub fn spawn(pool: PgPool) -> JoinHandle<()> {
    let path = snapshot_path();
    if !path.parent().is_some_and(Path::is_dir) {
        tracing::debug!(
            path = %path.display(),
            "clinical safety runtime directory absent; snapshot publishing idle until created"
        );
    }
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(PUBLISH_INTERVAL_SECS));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            interval.tick().await;
            publish_once(&pool, &path).await;
        }
    })
}

#[cfg(test)]
mod tests {
    use super::{
        ClinicalSafetyPayload, PUBLISH_INTERVAL_SECS, clamp_count, write_snapshot_atomically,
    };

    /// Atomic snapshot write produces valid JSON matching `medbrains-os-update` schema and cleans tmp.
    #[test]
    fn writes_atomic_json_and_clamps_counts() {
        assert_eq!(PUBLISH_INTERVAL_SECS, 15);
        assert_eq!(clamp_count(-5), 0);
        assert_eq!(clamp_count(7), 7);
        assert_eq!(clamp_count(i64::MAX), u32::MAX);

        let dir = std::env::temp_dir().join(format!("mb-safety-snap-{}", std::process::id()));
        drop(std::fs::remove_dir_all(&dir));
        assert!(std::fs::create_dir_all(&dir).is_ok());
        let target = dir.join("clinical-safety.json");
        let payload = ClinicalSafetyPayload {
            generated_at_unix: 1_765_000_000,
            active_ot_cases: 1,
            active_code_blue: 0,
            active_icu_monitors: 3,
            active_clinical_sessions: 2,
        };
        assert!(write_snapshot_atomically(&target, &payload).is_ok());
        let text = std::fs::read_to_string(&target).unwrap_or_default();
        let parsed: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
        assert_eq!(parsed["generated_at_unix"], 1_765_000_000);
        assert_eq!(parsed["active_ot_cases"], 1);
        assert_eq!(parsed["active_code_blue"], 0);
        assert_eq!(parsed["active_icu_monitors"], 3);
        assert_eq!(parsed["active_clinical_sessions"], 2);
        drop(std::fs::remove_dir_all(&dir));
    }
}
