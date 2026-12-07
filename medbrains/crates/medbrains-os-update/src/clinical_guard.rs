//! Clinical-aware reboot guardrails for `MedBrains` OS unattended updates.
//!
//! Ensures an unattended quiet-window reboot never disrupts an Operating Theatre
//! surgery, ICU bedside monitor stream, active Code Blue, or clinician session.
//! Every unknown tier and any corrupt or stale clinical snapshot fails closed;
//! corrupt deferral timestamps are ignored with a journal warning so they can
//! never starve security patches indefinitely.

use std::fs;
use std::io::{ErrorKind, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Deserialize;

use crate::paths;

/// Maximum age of a runtime clinical safety snapshot before it is treated as stale.
pub const MAX_SNAPSHOT_AGE_SECS: u64 = 180;
/// Maximum allowed future clock skew on a clinical safety snapshot timestamp.
pub const MAX_FUTURE_SKEW_SECS: u64 = 60;
/// Maximum clinician deferral horizon (4 hours). Timestamps beyond this horizon
/// (or non-numeric values) are ignored so a corrupt deferral cannot starve security updates.
pub const MAX_DEFER_SECS: u64 = 4 * 3600;

/// Machine criticality tier controlling whether unattended reboots are allowed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdateTier {
    /// OT / ICU / NICU / ED workstations: never auto-reboot unattended; manual apply only.
    CriticalManualOnly,
    /// Standard clinical wards/servers: quiet-window reboot only when clinical checks are clear
    /// (and a fresh snapshot is present whenever clinical guard enforcement is enabled).
    ClinicalGuarded,
    /// Non-clinical displays/TVs/admin kiosks: quiet-window reboot unless deferred or connected.
    NonClinicalAuto,
}

impl UpdateTier {
    /// Parse a tier setting string. Absent/empty defaults to [`Self::ClinicalGuarded`];
    /// any unrecognized value fails closed to [`Self::CriticalManualOnly`].
    #[must_use]
    pub fn parse(raw: Option<&str>) -> Self {
        let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
            return Self::ClinicalGuarded;
        };
        match trimmed {
            "clinical_guarded" => Self::ClinicalGuarded,
            "non_clinical_auto" => Self::NonClinicalAuto,
            // Explicit "critical_manual_only" and any unknown/corrupt setting fail closed.
            _ => Self::CriticalManualOnly,
        }
    }
}

/// Live clinical activity counters written by `medbrains-server` to [`paths::CLINICAL_SAFETY_FILE`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct ClinicalSafetySnapshot {
    /// UNIX epoch seconds when the snapshot was generated.
    pub generated_at_unix: u64,
    /// Active Operating Theatre surgeries or anaesthesia cases in progress.
    pub active_ot_cases: u32,
    /// Active Code Blue / emergency resuscitation alerts.
    pub active_code_blue: u32,
    /// Active ICU/NICU/ED bedside monitor streams ingesting live vitals.
    pub active_icu_monitors: u32,
    /// Active clinician chart/prescription editing sessions within the grace window.
    pub active_clinical_sessions: u32,
}

/// Reason an unattended quiet-window reboot was vetoed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RebootVeto {
    /// Machine tier forbids unattended reboots (OT / ICU / ED).
    TierManualOnly,
    /// A clinician deferred unattended updates until `until_unix`.
    ClinicianDeferred { until_unix: u64 },
    /// One or more OT surgeries / anaesthesia cases are in progress.
    ActiveOtSurgery(u32),
    /// One or more Code Blue alerts are active.
    ActiveCodeBlue(u32),
    /// One or more ICU bedside monitors are actively streaming.
    ActiveIcuMonitors(u32),
    /// One or more clinicians have active chart/order sessions.
    ActiveClinicalSessions(u32),
    /// Required clinical safety snapshot is missing or stale.
    SafetySnapshotMissingOrStale,
    /// Clinical safety snapshot or host setting file could not be read or parsed.
    SafetySnapshotUnreadable,
}

/// Pure, deterministic evaluation of all clinical reboot guardrails.
///
/// # Errors
/// Returns the first [`RebootVeto`] that forbids an unattended reboot right now.
pub fn evaluate_reboot_guard(
    tier: UpdateTier,
    defer_raw: Option<&str>,
    snapshot_raw: Option<&str>,
    require_snapshot: bool,
    now_unix: u64,
) -> Result<(), RebootVeto> {
    if tier == UpdateTier::CriticalManualOnly {
        return Err(RebootVeto::TierManualOnly);
    }
    check_deferral(defer_raw, now_unix)?;
    if tier == UpdateTier::NonClinicalAuto {
        return Ok(());
    }
    let Some(text) = snapshot_raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return if require_snapshot {
            Err(RebootVeto::SafetySnapshotMissingOrStale)
        } else {
            Ok(())
        };
    };
    let snap: ClinicalSafetySnapshot =
        serde_json::from_str(text).map_err(|_| RebootVeto::SafetySnapshotUnreadable)?;
    if snap.generated_at_unix > now_unix.saturating_add(MAX_FUTURE_SKEW_SECS)
        || now_unix.saturating_sub(snap.generated_at_unix) > MAX_SNAPSHOT_AGE_SECS
    {
        return Err(RebootVeto::SafetySnapshotMissingOrStale);
    }
    if snap.active_ot_cases > 0 {
        return Err(RebootVeto::ActiveOtSurgery(snap.active_ot_cases));
    }
    if snap.active_code_blue > 0 {
        return Err(RebootVeto::ActiveCodeBlue(snap.active_code_blue));
    }
    if snap.active_icu_monitors > 0 {
        return Err(RebootVeto::ActiveIcuMonitors(snap.active_icu_monitors));
    }
    if snap.active_clinical_sessions > 0 {
        return Err(RebootVeto::ActiveClinicalSessions(
            snap.active_clinical_sessions,
        ));
    }
    Ok(())
}

/// Check optional clinician deferral timestamp (valid up to [`MAX_DEFER_SECS`] ahead).
/// Unparseable or out-of-horizon timestamps are ignored with a journal warning so a corrupt
/// deferral file can never starve security updates indefinitely.
fn check_deferral(defer_raw: Option<&str>, now_unix: u64) -> Result<(), RebootVeto> {
    let Some(trimmed) = defer_raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    let Ok(until_unix) = trimmed.parse::<u64>() else {
        drop(writeln!(
            std::io::stderr(),
            "ignoring unreadable update deferral value"
        ));
        return Ok(());
    };
    let max_valid = now_unix
        .saturating_add(MAX_DEFER_SECS)
        .saturating_add(MAX_FUTURE_SKEW_SECS);
    if until_unix > max_valid {
        drop(writeln!(
            std::io::stderr(),
            "ignoring out-of-horizon update deferral timestamp ({until_unix})"
        ));
        return Ok(());
    }
    if until_unix > now_unix {
        return Err(RebootVeto::ClinicianDeferred { until_unix });
    }
    Ok(())
}

/// Read an optional settings/runtime file, failing closed on any I/O error other than `NotFound`.
fn read_optional_file(path: &str) -> Result<Option<String>, RebootVeto> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err(RebootVeto::SafetySnapshotUnreadable),
    }
}

/// Read on-disk OS tier, deferral, and runtime clinical safety snapshot and evaluate.
///
/// Any present snapshot file is strictly validated on `ClinicalGuarded` hosts (corrupt or stale
/// always fails closed). When [`paths::CLINICAL_GUARD_ENFORCED_FILE`] exists (installed alongside
/// the clinical-safety publisher), a missing snapshot also fails closed on every `ClinicalGuarded`
/// host regardless of role; before the publisher is enabled, missing snapshots do not block
/// quiet-window security patches.
///
/// # Errors
/// Returns [`RebootVeto`] if unattended reboot must wait.
pub fn check_host_reboot_guard() -> Result<(), RebootVeto> {
    let tier_raw = read_optional_file(paths::TIER_FILE)?;
    let defer_raw = read_optional_file(paths::DEFER_UNTIL_FILE)?;
    let snap_raw = read_optional_file(paths::CLINICAL_SAFETY_FILE)?;
    let enforced = Path::new(paths::CLINICAL_GUARD_ENFORCED_FILE).exists();
    let now_unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| RebootVeto::SafetySnapshotMissingOrStale)?
        .as_secs();
    let tier = UpdateTier::parse(tier_raw.as_deref());
    let require_snapshot = enforced && tier != UpdateTier::NonClinicalAuto;
    evaluate_reboot_guard(
        tier,
        defer_raw.as_deref(),
        snap_raw.as_deref(),
        require_snapshot,
        now_unix,
    )
}

#[cfg(test)]
mod tests {
    use super::{RebootVeto, UpdateTier, evaluate_reboot_guard};

    fn snap(ts: u64, ot: u32, code_blue: u32, icu: u32, sessions: u32) -> String {
        format!(
            r#"{{"generated_at_unix":{ts},"active_ot_cases":{ot},"active_code_blue":{code_blue},"active_icu_monitors":{icu},"active_clinical_sessions":{sessions}}}"#
        )
    }

    #[test]
    fn parses_tiers_and_handles_bounded_deferrals() {
        assert_eq!(UpdateTier::parse(None), UpdateTier::ClinicalGuarded);
        assert_eq!(
            UpdateTier::parse(Some("critical_manual_only")),
            UpdateTier::CriticalManualOnly
        );
        assert_eq!(
            UpdateTier::parse(Some("non_clinical_auto")),
            UpdateTier::NonClinicalAuto
        );
        assert_eq!(
            UpdateTier::parse(Some("typo-tier")),
            UpdateTier::CriticalManualOnly
        );

        let now = 1_765_000_000;
        let clean = snap(now - 20, 0, 0, 0, 0);
        assert_eq!(
            evaluate_reboot_guard(UpdateTier::ClinicalGuarded, None, Some(&clean), true, now),
            Ok(())
        );
        assert_eq!(
            evaluate_reboot_guard(
                UpdateTier::CriticalManualOnly,
                None,
                Some(&clean),
                true,
                now
            ),
            Err(RebootVeto::TierManualOnly)
        );
        assert_eq!(
            evaluate_reboot_guard(
                UpdateTier::ClinicalGuarded,
                Some(&(now + 1800).to_string()),
                Some(&clean),
                true,
                now
            ),
            Err(RebootVeto::ClinicianDeferred {
                until_unix: now + 1800
            })
        );
        // Expired, far-future, and unreadable deferrals never starve security updates forever.
        for defer in [
            (now - 5).to_string(),
            (now + 999_999).to_string(),
            "bad".to_owned(),
        ] {
            assert_eq!(
                evaluate_reboot_guard(
                    UpdateTier::ClinicalGuarded,
                    Some(&defer),
                    Some(&clean),
                    true,
                    now
                ),
                Ok(())
            );
        }
    }

    #[test]
    fn enforces_clinical_activity_vetoes_and_snapshot_enforcement() {
        let now = 1_765_000_000;
        for (raw, expected) in [
            (snap(now - 10, 2, 0, 0, 0), RebootVeto::ActiveOtSurgery(2)),
            (snap(now - 10, 0, 1, 0, 0), RebootVeto::ActiveCodeBlue(1)),
            (snap(now - 10, 0, 0, 4, 0), RebootVeto::ActiveIcuMonitors(4)),
            (
                snap(now - 10, 0, 0, 0, 3),
                RebootVeto::ActiveClinicalSessions(3),
            ),
            (
                snap(now - 300, 0, 0, 0, 0),
                RebootVeto::SafetySnapshotMissingOrStale,
            ),
            ("not-json".to_owned(), RebootVeto::SafetySnapshotUnreadable),
        ] {
            assert_eq!(
                evaluate_reboot_guard(UpdateTier::ClinicalGuarded, None, Some(&raw), false, now),
                Err(expected)
            );
        }
        // Enforced mode fails closed when snapshot is missing on any ClinicalGuarded host.
        assert_eq!(
            evaluate_reboot_guard(UpdateTier::ClinicalGuarded, None, None, true, now),
            Err(RebootVeto::SafetySnapshotMissingOrStale)
        );
        // Pre-publisher mode (require_snapshot = false) allows missing snapshot.
        assert_eq!(
            evaluate_reboot_guard(UpdateTier::ClinicalGuarded, None, None, false, now),
            Ok(())
        );
        // Non-clinical hosts never require a clinical snapshot even when enforced.
        assert_eq!(
            evaluate_reboot_guard(UpdateTier::NonClinicalAuto, None, None, true, now),
            Ok(())
        );
    }
}
