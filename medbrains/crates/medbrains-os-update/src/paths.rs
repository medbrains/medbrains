//! Where update state, settings and keys live.

/// What only the updater reads and writes, on the data disk.
pub const STATE_DIR: &str = "/var/lib/medbrains/update";
/// The record of updates.
pub const STATE_FILE: &str = "/var/lib/medbrains/update/state.json";
/// A bundle being fetched and checked.
pub const STAGING_DIR: &str = "/var/lib/medbrains/update/staging";
/// The inactive slot, mounted to give it this machine's identity. In memory, gone at restart.
pub const SLOT_MOUNT: &str = "/run/medbrains-update/slot";
/// A USB stick, mounted to read a bundle from it.
pub const USB_MOUNT: &str = "/run/medbrains-update/usb";
/// Public keys in the image, one `<id>.pub` per key.
pub const KEYS_DIR: &str = "/usr/share/medbrains/update-keys";
/// The address updates come from; no file means this machine never looks.
pub const URL_FILE: &str = "/var/lib/medbrains-settings/update-url";
/// A private certificate authority for a hospital's own mirror.
pub const CA_FILE: &str = "/var/lib/medbrains-settings/update-ca.pem";
/// The quiet window, as `02:00-04:00` in local time; no file means only a person applies.
pub const WINDOW_FILE: &str = "/var/lib/medbrains-settings/update-window";
/// How long a new version gets to pass its checks, in seconds, for slower hardware.
pub const HEALTH_SECONDS_FILE: &str = "/var/lib/medbrains-settings/update-health-seconds";
/// Machine criticality tier (`critical_manual_only`, `clinical_guarded`, `non_clinical_auto`).
pub const TIER_FILE: &str = "/var/lib/medbrains-settings/update-tier";
/// Clinician deferral deadline in UNIX epoch seconds (bounded to 4 hours).
pub const DEFER_UNTIL_FILE: &str = "/var/lib/medbrains-settings/update-defer-until";
/// Runtime clinical safety snapshot written by the server (OT, Code Blue, ICU, active charts).
pub const CLINICAL_SAFETY_FILE: &str = "/run/medbrains/clinical-safety.json";
/// Marker file present once the clinical-safety publisher is active, enforcing strict fail-closed
/// rejection when [`CLINICAL_SAFETY_FILE`] is missing on `clinical_guarded` hosts.
pub const CLINICAL_GUARD_ENFORCED_FILE: &str =
    "/var/lib/medbrains-settings/clinical-guard-enforced";
