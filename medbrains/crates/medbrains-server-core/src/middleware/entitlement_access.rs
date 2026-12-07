//! Brick access-level evaluation supporting statutory `read_only_archive` and
//! `provisioning` lifecycle states (Control Plane Locked Decision #2).

use std::collections::HashMap;
use std::hash::BuildHasher;

use axum::http::Method;
use medbrains_authz::decision::Outcome;
use medbrains_core::bricks;
use medbrains_core::onboarding::is_add_on_module;

/// Effective runtime access granted to a brick for a tenant.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BrickAccess {
    /// Brick and every dependency are active: reads and writes are allowed.
    ReadWrite,
    /// Brick (or a dependency) is archived for statutory retention: safe reads
    /// (`GET`, `HEAD`, `OPTIONS`) stay open for viewing/printing/export while
    /// mutations (`POST`, `PUT`, `PATCH`, `DELETE`) are refused with 403.
    ReadOnlyArchive,
    /// Brick is disabled, provisioning, or an unlicensed add-on: all requests refused.
    Denied,
    /// License store could not be read: fail closed with 503.
    Unknown,
}

impl BrickAccess {
    /// Collapse access into a binary write-capable [`Outcome`] for legacy callers.
    #[must_use]
    pub const fn write_outcome(self) -> Outcome {
        match self {
            Self::ReadWrite => Outcome::Allow,
            Self::ReadOnlyArchive | Self::Denied => Outcome::Deny,
            Self::Unknown => Outcome::Unknown,
        }
    }

    /// True when HTTP `method` is permitted under this brick access level.
    #[must_use]
    pub fn allows_method(self, method: &Method) -> bool {
        match self {
            Self::ReadWrite => true,
            Self::ReadOnlyArchive => {
                matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS)
            }
            Self::Denied | Self::Unknown => false,
        }
    }
}

/// Pure single-module access decision from its stored `module_config.status`.
#[must_use]
pub fn module_access_level(code: &str, status: Option<&str>) -> BrickAccess {
    match status {
        Some("disabled" | "provisioning") => BrickAccess::Denied,
        Some("read_only_archive") => BrickAccess::ReadOnlyArchive,
        Some("enabled") => BrickAccess::ReadWrite,
        _ if is_add_on_module(code) => BrickAccess::Denied,
        _ => BrickAccess::ReadWrite,
    }
}

/// Resolve effective [`BrickAccess`] across `code` and every brick it depends on.
///
/// Any `Denied` dependency denies the brick; otherwise any `ReadOnlyArchive`
/// dependency degrades the brick to `ReadOnlyArchive` so writes never proceed
/// against an archived prerequisite.
pub fn effective_access<S: BuildHasher>(
    code: &str,
    by_code: &HashMap<String, String, S>,
) -> BrickAccess {
    let needed = bricks::with_dependencies(&[code]);
    if needed.is_empty() {
        return module_access_level(code, by_code.get(code).map(String::as_str));
    }
    let mut archived = false;
    for id in needed {
        match module_access_level(id, by_code.get(id).map(String::as_str)) {
            BrickAccess::Denied | BrickAccess::Unknown => return BrickAccess::Denied,
            BrickAccess::ReadOnlyArchive => archived = true,
            BrickAccess::ReadWrite => {}
        }
    }
    if archived {
        BrickAccess::ReadOnlyArchive
    } else {
        BrickAccess::ReadWrite
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::collections::HashMap;

    use axum::http::Method;
    use medbrains_authz::decision::Outcome;

    use super::{BrickAccess, effective_access, module_access_level};

    fn statuses(rows: &[(&str, &str)]) -> HashMap<String, String> {
        rows.iter()
            .map(|(c, s)| ((*c).to_owned(), (*s).to_owned()))
            .collect()
    }

    #[test]
    fn read_only_archive_allows_reads_and_blocks_mutations() {
        let access = module_access_level("cath_lab", Some("read_only_archive"));
        assert_eq!(access, BrickAccess::ReadOnlyArchive);
        assert!(access.allows_method(&Method::GET));
        assert!(access.allows_method(&Method::HEAD));
        assert!(access.allows_method(&Method::OPTIONS));
        assert!(!access.allows_method(&Method::POST));
        assert!(!access.allows_method(&Method::PUT));
        assert!(!access.allows_method(&Method::PATCH));
        assert!(!access.allows_method(&Method::DELETE));
        assert_eq!(access.write_outcome(), Outcome::Deny);
    }

    #[test]
    fn provisioning_blocks_all_traffic_until_enabled() {
        let access = module_access_level("lab", Some("provisioning"));
        assert_eq!(access, BrickAccess::Denied);
        assert!(!access.allows_method(&Method::GET));
        assert!(!access.allows_method(&Method::POST));
    }

    #[test]
    fn archived_dependency_degrades_dependent_brick_to_read_only_archive() {
        let map = statuses(&[
            ("registration", "read_only_archive"),
            ("pharmacy", "enabled"),
        ]);
        assert_eq!(
            effective_access("pharmacy", &map),
            BrickAccess::ReadOnlyArchive
        );

        let disabled_dep = statuses(&[
            ("registration", "disabled"),
            ("pharmacy", "read_only_archive"),
        ]);
        assert_eq!(
            effective_access("pharmacy", &disabled_dep),
            BrickAccess::Denied
        );
    }
}
