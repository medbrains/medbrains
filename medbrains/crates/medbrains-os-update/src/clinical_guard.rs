//! Clinical-aware reboot guardrails for `MedBrains` OS unattended updates.
//!
//! Ensures an unattended quiet-window reboot never disrupts an Operating Theatre
//! surgery, ICU bedside monitor stream, active Code Blue, or clinician session.
//! Any unknown tier fails closed to [`UpdateTier::CriticalManualOnly`], every host
//! configured as [`UpdateTier::ClinicalGuarded`] requires a fresh clean snapshot,
//! and corrupt deferral timestamps are ignored with a journal warning so they can
//! never starve security patches indefinitely.

use std::fs;
use std::io::{ErrorKind, Write};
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
    /// Clinical wards and servers: quiet-window reboot only with a fresh, clean clinical snapshot.
    ClinicalGuarded,
    /// Non-clinical displays/TVs/admin kiosks: quiet-window reboot unless deferred or connected.
    NonClinicalAuto,
}

impl UpdateTier {
    /// Parse an optional tier setting string.
    ///
    /// Returns `None` when `update-tier` is absent/empty (pre-rollout host); any unrecognized
    /// non-empty value fails closed to `Some(Self::CriticalManualOnly)`.
    #[must_use]
    pub fn parse(raw: Option<&str>) -> Option<Self> {
        let trimmed = raw.map(str::trim).filter(|s| !s.is_empty())?;
        Some(match trimmed {
            "clinical_guarded" => Self::ClinicalGuarded,
            "non_clinical_auto" => Self::NonClinicalAuto,
            // Explicit "critical_manual_only" and any unknown/corrupt setting fail closed.
            _ => Self::CriticalManualOnly,
        })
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

/// Pure, deterministic evaluation of all clinical reboot guardrails for an explicit [`UpdateTier`].
///
/// [`UpdateTier::ClinicalGuarded`] always requires a fresh, valid, clean clinical safety snapshot.
///
/// # Errors
/// Returns the first [`RebootVeto`] that forbids an unattended reboot right now.
pub fn evaluate_reboot_guard(
    tier: UpdateTier,
    defer_raw: Option<&str>,
    snapshot_raw: Option<&str>,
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
        return Err(RebootVeto::SafetySnapshotMissingOrStale);
    };
    validate_snapshot(text, now_unix)
}

/// Evaluates raw on-disk settings (`update-tier`, `update-defer-until`, `clinical-safety.json`).
///
/// When `update-tier` is configured, its rules are strictly enforced (including requiring a fresh
/// snapshot for every `clinical_guarded` host). When `update-tier` is absent on a pre-rollout box,
/// clinician deferrals and any present `clinical-safety.json` are still strictly enforced without
/// blocking quiet-window security patches before the publisher is deployed.
///
/// # Errors
/// Returns the first [`RebootVeto`] that forbids an unattended reboot right now.
pub fn evaluate_host_guard(
    tier_raw: Option<&str>,
    defer_raw: Option<&str>,
    snapshot_raw: Option<&str>,
    now_unix: u64,
) -> Result<(), RebootVeto> {
    if let Some(tier) = UpdateTier::parse(tier_raw) {
        return evaluate_reboot_guard(tier, defer_raw, snapshot_raw, now_unix);
    }
    check_deferral(defer_raw, now_unix)?;
    if let Some(text) = snapshot_raw.map(str::trim).filter(|s| !s.is_empty()) {
        return validate_snapshot(text, now_unix);
    }
    Ok(())
}

/// Parses and validates freshness and clinical safety counters of a JSON safety snapshot.
fn validate_snapshot(text: &str, now_unix: u64) -> Result<(), RebootVeto> {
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
/// Any unreadable setting file (non-`NotFound` I/O error) or invalid host clock fails closed.
///
/// # Errors
/// Returns [`RebootVeto`] if unattended reboot must wait.
pub fn check_host_reboot_guard() -> Result<(), RebootVeto> {
    let tier_raw = read_optional_file(paths::TIER_FILE)?;
    let defer_raw = read_optional_file(paths::DEFER_UNTIL_FILE)?;
    let snap_raw = read_optional_file(paths::CLINICAL_SAFETY_FILE)?;
    let now_unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| RebootVeto::SafetySnapshotMissingOrStale)?
        .as_secs();
    evaluate_host_guard(
        tier_raw.as_deref(),
        defer_raw.as_deref(),
        snap_raw.as_deref(),
        now_unix,
    )
}

#[cfg(test)]
mod tests {
    use super::{RebootVeto, UpdateTier, evaluate_host_guard, evaluate_reboot_guard};

    fn snap(ts: u64, ot: u32, code_blue: u32, icu: u32, sessions: u32) -> String {
        format!(
            r#"{{"generated_at_unix":{ts},"active_ot_cases":{ot},"active_code_blue":{code_blue},"active_icu_monitors":{icu},"active_clinical_sessions":{sessions}}}"#
        )
    }

    #[test]
    fn parses_tiers_and_handles_bounded_deferrals() {
        assert_eq!(UpdateTier::parse(None), None);
        assert_eq!(
            UpdateTier::parse(Some("critical_manual_only")),
            Some(UpdateTier::CriticalManualOnly)
        );
        assert_eq!(
            UpdateTier::parse(Some("clinical_guarded")),
            Some(UpdateTier::ClinicalGuarded)
        );
        assert_eq!(
            UpdateTier::parse(Some("non_clinical_auto")),
            Some(UpdateTier::NonClinicalAuto)
        );
        assert_eq!(
            UpdateTier::parse(Some("typo-tier")),
            Some(UpdateTier::CriticalManualOnly)
        );

        let now = 1_765_000_000;
        let clean = snap(now - 20, 0, 0, 0, 0);
        assert_eq!(
            evaluate_reboot_guard(UpdateTier::ClinicalGuarded, None, Some(&clean), now),
            Ok(())
        );
        assert_eq!(
            evaluate_reboot_guard(UpdateTier::CriticalManualOnly, None, Some(&clean), now),
            Err(RebootVeto::TierManualOnly)
        );
        assert_eq!(
            evaluate_reboot_guard(
                UpdateTier::ClinicalGuarded,
                Some(&(now + 1800).to_string()),
                Some(&clean),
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
                evaluate_reboot_guard(UpdateTier::ClinicalGuarded, Some(&defer), Some(&clean), now),
                Ok(())
            );
        }
    }

    #[test]
    fn enforces_clinical_activity_vetoes_and_fail_closed_snapshots() {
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
                evaluate_reboot_guard(UpdateTier::ClinicalGuarded, None, Some(&raw), now),
                Err(expected)
            );
            // Even on an unconfigured host, any present snapshot is strictly enforced.
            assert_eq!(
                evaluate_host_guard(None, None, Some(&raw), now),
                Err(expected)
            );
        }
        // Any ClinicalGuarded host (main or workstation) fails closed when snapshot is missing.
        assert_eq!(
            evaluate_host_guard(Some("clinical_guarded"), None, None, now),
            Err(RebootVeto::SafetySnapshotMissingOrStale)
        );
        // Unconfigured pre-rollout hosts without a snapshot keep quiet-window security updates working.
        assert_eq!(evaluate_host_guard(None, None, None, now), Ok(()));
        // Non-clinical hosts never require a clinical snapshot.
        assert_eq!(
            evaluate_host_guard(Some("non_clinical_auto"), None, None, now),
            Ok(())
        );
    }
}
