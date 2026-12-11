//! Edge cross-origin isolation, CSP, and Report-Only Trusted Types headers for `medbrains-proxy`.

#![allow(clippy::redundant_pub_crate)]

use pingora_error::Result;
use pingora_http::ResponseHeader;

use crate::config;

/// `Cross-Origin-Opener-Policy` allowing Razorpay/Cashfree/OAuth checkout popups.
pub(crate) const COOP: &str = "same-origin-allow-popups";
/// `Cross-Origin-Resource-Policy` blocking cross-origin no-cors reads of HTML, APIs, and assets.
pub(crate) const CORP: &str = "same-origin";
/// Report-Only Trusted Types policy so DOM-XSS sinks are observed before enforcing.
pub(crate) const TT_RO: &str = "require-trusted-types-for 'script'";

/// Applies COOP, CORP, CSP, and Report-Only Trusted Types headers to non-passthrough responses.
pub(crate) fn apply_isolation_and_csp(
    resp: &mut ResponseHeader,
    path: &str,
    default_csp: &str,
) -> Result<()> {
    let (policy, is_pdf) = {
        let ct = resp
            .headers
            .get("content-type")
            .and_then(|v| v.to_str().ok());
        let pdf = ct
            .map(str::trim)
            .is_some_and(|v| v.to_ascii_lowercase().starts_with("application/pdf"));
        (config::csp_for_response(path, ct, default_csp), pdf)
    };
    resp.insert_header("Cross-Origin-Opener-Policy", COOP)?;
    resp.insert_header("Cross-Origin-Resource-Policy", CORP)?;
    resp.remove_header("content-security-policy");
    resp.insert_header("Content-Security-Policy", policy)?;
    resp.remove_header("content-security-policy-report-only");
    if !is_pdf {
        resp.insert_header("Content-Security-Policy-Report-Only", TT_RO)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{COOP, CORP, TT_RO, apply_isolation_and_csp};
    use crate::config::ProxyConfig;
    use pingora_http::ResponseHeader;

    /// Verifies COOP, CORP, CSP-RO, and a CSP substring for one `(path, content_type)` route.
    fn check(csp: &str, path: &str, ct: &str, ro: Option<&str>, sub: &str) -> anyhow::Result<()> {
        let mut r = ResponseHeader::build(200, None)?;
        r.insert_header("Content-Type", ct)?;
        apply_isolation_and_csp(&mut r, path, csp)?;
        let h = |k: &str| r.headers.get(k).and_then(|v| v.to_str().ok());
        assert_eq!(h("cross-origin-opener-policy"), Some(COOP));
        assert_eq!(h("cross-origin-resource-policy"), Some(CORP));
        assert_eq!(h("content-security-policy-report-only"), ro);
        assert!(h("content-security-policy").is_some_and(|v| v.contains(sub)));
        Ok(())
    }

    #[test]
    fn emits_isolation_csp_and_trusted_types_for_html_pdf_and_turnstile() -> anyhow::Result<()> {
        let cfg: ProxyConfig = toml::from_str(
            "[[routes]]\ndomain = \"hims.example.in\"\nupstream = \"127.0.0.1:3000\"\n",
        )?;
        let (c, ro) = (cfg.content_security_policy(), Some(TT_RO));
        check(&c, "/dashboard", "text/html", ro, "default-src 'self'")?;
        check(&c, "/doc/1", "application/pdf", None, "object-src 'self'")?;
        check(&c, "/login", "text/html", ro, "challenges.cloudflare.com")
    }
}
