//! Startup check for `COOKIE_DOMAIN` vs verified tenant custom domains (#6061).
//!
//! Leaving `COOKIE_DOMAIN` unset produces host-only cookies so a multi-hospital
//! server can serve multiple verified host names without browsers rejecting
//! session cookies. When `COOKIE_DOMAIN` is set, any verified tenant domain
//! outside that scope cannot sign in.

use medbrains_infra_settings::preflight::Finding;
use sqlx::PgPool;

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

/// Evaluates `COOKIE_DOMAIN` against a list of verified tenant domains.
#[must_use]
pub fn evaluate(cookie_domain: Option<&str>, verified_domains: &[String]) -> Finding {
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
pub async fn check(owner_pool: &PgPool, cookie_domain: Option<&str>) -> Finding {
    let Some(domain) = cookie_domain.map(str::trim).filter(|d| !d.is_empty()) else {
        return evaluate(None, &[]);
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
        Ok(domains) => evaluate(Some(domain), &domains),
        Err(err) => Finding::warn(
            "env.cookie_domain",
            format!("could not read verified tenant domains: {err}"),
            "Check database connectivity or unset COOKIE_DOMAIN for multi-hospital servers",
        ),
    }
}

#[cfg(test)]
mod tests {
    use medbrains_infra_settings::preflight::Level;

    use super::{evaluate, host_matches_cookie_domain};

    #[test]
    fn unset_cookie_domain_allows_multiple_verified_hosts() {
        let domains = vec![
            "app.medbrains.in".to_owned(),
            "apollo.medbrains.in".to_owned(),
        ];
        let finding = evaluate(None, &domains);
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
        let finding = evaluate(Some("app.medbrains.in"), &domains);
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
