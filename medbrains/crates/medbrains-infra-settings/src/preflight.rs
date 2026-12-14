//! The startup checks' report: what the server found about its own setup when
//! it booted. Written once by `medbrains-server`, read by the infrastructure
//! screen, so an administrator sees the same findings the log printed.

use std::sync::OnceLock;

use serde::Serialize;

/// How bad a finding is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Level {
    Ok,
    /// Works, but should be fixed; never stops a boot.
    Warn,
    /// Unsafe to serve patients. Stops a production boot.
    Fail,
}

/// One check's answer.
#[derive(Debug, Clone, Serialize)]
pub struct Finding {
    /// Stable id, e.g. `env.identifier_key`.
    pub check: &'static str,
    pub level: Level,
    /// What was found, in words an operator can act on.
    pub detail: String,
    /// How to fix it, when it is not `Ok`.
    pub fix: Option<&'static str>,
}

impl Finding {
    #[must_use]
    pub fn ok(check: &'static str, detail: impl Into<String>) -> Self {
        Self {
            check,
            level: Level::Ok,
            detail: detail.into(),
            fix: None,
        }
    }

    #[must_use]
    pub fn warn(check: &'static str, detail: impl Into<String>, fix: &'static str) -> Self {
        Self {
            check,
            level: Level::Warn,
            detail: detail.into(),
            fix: Some(fix),
        }
    }

    #[must_use]
    pub fn fail(check: &'static str, detail: impl Into<String>, fix: &'static str) -> Self {
        Self {
            check,
            level: Level::Fail,
            detail: detail.into(),
            fix: Some(fix),
        }
    }
}

static REPORT: OnceLock<Vec<Finding>> = OnceLock::new();

/// Keep this boot's findings for the infrastructure screen. Later calls are
/// ignored: the report describes the boot, not the present moment.
pub fn record(findings: Vec<Finding>) {
    let _ = REPORT.set(findings);
}

/// This boot's findings; empty before the checks have run.
#[must_use]
pub fn report() -> &'static [Finding] {
    REPORT.get().map_or(&[], Vec::as_slice)
}

/// True when a browser on `host` accepts cookies scoped to `cookie_domain` (RFC 6265).
#[must_use]
pub fn host_matches_cookie_domain(host: &str, cookie_domain: &str) -> bool {
    let host = host.trim().trim_end_matches('.').to_ascii_lowercase();
    let domain = cookie_domain
        .trim()
        .trim_start_matches('.')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host.is_empty() || domain.is_empty() {
        return false;
    }
    host == domain || host.ends_with(&format!(".{domain}"))
}

/// Evaluates `COOKIE_DOMAIN` against a list of active verified tenant custom domains (#6061).
#[must_use]
pub fn evaluate_cookie_domain(cookie_domain: Option<&str>, verified_domains: &[String]) -> Finding {
    let Some(domain) = cookie_domain.map(str::trim).filter(|d| !d.is_empty()) else {
        return Finding::ok(
            "env.cookie_domain",
            "unset: session cookies are host-only (recommended for multi-hospital servers)",
        );
    };
    let blocked: Vec<&str> = verified_domains
        .iter()
        .map(String::as_str)
        .filter(|h| !host_matches_cookie_domain(h, domain))
        .collect();
    if blocked.is_empty() {
        return Finding::ok(
            "env.cookie_domain",
            format!("COOKIE_DOMAIN={domain} covers all verified tenant domains"),
        );
    }
    Finding::warn(
        "env.cookie_domain",
        format!(
            "COOKIE_DOMAIN={domain} blocks sign-in on verified tenant domain(s): {}",
            blocked.join(", ")
        ),
        "Unset COOKIE_DOMAIN on multi-hospital servers so session cookies are host-only",
    )
}

/// Queries active verified tenant custom domains and checks them against `COOKIE_DOMAIN`.
pub async fn check_cookie_domain(
    owner_pool: &sqlx::PgPool,
    cookie_domain: Option<&str>,
) -> Finding {
    let Some(domain) = cookie_domain.map(str::trim).filter(|d| !d.is_empty()) else {
        return evaluate_cookie_domain(None, &[]);
    };
    match sqlx::query_scalar::<_, String>(
        "SELECT custom_domain FROM tenants \
         WHERE is_active = true AND custom_domain IS NOT NULL \
           AND custom_domain_verified_at IS NOT NULL \
         ORDER BY custom_domain",
    )
    .fetch_all(owner_pool)
    .await
    {
        Ok(domains) => evaluate_cookie_domain(Some(domain), &domains),
        Err(err) => Finding::warn(
            "env.cookie_domain",
            format!("could not read verified tenant domains: {err}"),
            "Check database connectivity or unset COOKIE_DOMAIN for multi-hospital servers",
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::{Level, evaluate_cookie_domain, host_matches_cookie_domain};

    #[test]
    fn unset_cookie_domain_allows_multiple_verified_hosts() {
        let domains = vec![
            "app.medbrains.in".to_owned(),
            "apollo.medbrains.in".to_owned(),
        ];
        let finding = evaluate_cookie_domain(None, &domains);
        assert_eq!(finding.level, Level::Ok);
        assert!(finding.detail.contains("host-only"));
    }

    #[test]
    fn pinned_cookie_domain_warns_and_names_blocked_tenant_domains() {
        let domains = vec![
            "app.medbrains.in".to_owned(),
            "clinic-b.medbrains.in".to_owned(),
            "otherhospital.org".to_owned(),
        ];
        let finding = evaluate_cookie_domain(Some("app.medbrains.in"), &domains);
        assert_eq!(finding.level, Level::Warn);
        assert!(finding.detail.contains("clinic-b.medbrains.in"));
        assert!(finding.detail.contains("otherhospital.org"));
        assert!(!finding.detail.contains("app.medbrains.in,"));
    }

    #[test]
    fn domain_matching_handles_subdomains_without_suffix_confusion() {
        assert!(host_matches_cookie_domain(
            "clinic.example.org",
            ".example.org"
        ));
        assert!(host_matches_cookie_domain("EXAMPLE.ORG", "example.org"));
        assert!(!host_matches_cookie_domain(
            "evilexample.org",
            "example.org"
        ));
    }
}
