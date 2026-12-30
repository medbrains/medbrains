use serde::Deserialize;
use std::net::ToSocketAddrs;

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct ProxyConfig {
    pub(crate) http_port: Option<u16>,
    pub(crate) https_port: Option<u16>,
    pub(crate) body_limit_bytes: Option<u64>,
    pub(crate) block_source_maps: Option<bool>,
    pub(crate) content_security_policy: Option<String>,
    pub(crate) downstream_read_timeout_ms: Option<u64>,
    pub(crate) downstream_write_timeout_ms: Option<u64>,
    pub(crate) upstream_connect_timeout_ms: Option<u64>,
    pub(crate) upstream_total_timeout_ms: Option<u64>,
    pub(crate) upstream_read_timeout_ms: Option<u64>,
    pub(crate) upstream_idle_timeout_ms: Option<u64>,
    pub(crate) drain_timeout_ms: Option<u64>,
    #[serde(default)]
    pub(crate) edge_policies: Vec<EdgePolicyConfig>,
    pub(crate) routes: Vec<RouteConfig>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct EdgePolicyConfig {
    pub(crate) prefix: String,
    pub(crate) class: Option<String>,
    pub(crate) upstream: Option<String>,
    pub(crate) body_limit_bytes: Option<u64>,
    pub(crate) upstream_total_timeout_ms: Option<u64>,
    pub(crate) upstream_read_timeout_ms: Option<u64>,
    pub(crate) require_idempotency_key: Option<bool>,
    pub(crate) retry_after_seconds: Option<u64>,
    pub(crate) cache_control: Option<String>,
    pub(crate) block: Option<bool>,
    pub(crate) allowed_methods: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct RouteConfig {
    pub(crate) domain: String,
    pub(crate) upstream: String,
    #[serde(default)]
    pub(crate) cors_allowed_origins: Vec<String>,
    #[serde(rename = "gzip")]
    pub(crate) _gzip: Option<bool>,
    /// Per-domain TLS cert (for SNI)
    pub(crate) cert_path: Option<String>,
    /// A self-contained application with its own login and its own security
    /// headers (the Rustrak error tracker): none of the MedBrains edge policies,
    /// the MedBrains CSP or the SPA fallback apply — only the global body
    /// limit, the framing checks and the source-map block.
    #[serde(default)]
    pub(crate) passthrough: bool,
    pub(crate) key_path: Option<String>,
}

impl ProxyConfig {
    pub(crate) fn load(path: &str) -> anyhow::Result<Self> {
        let contents = std::fs::read_to_string(path)?;
        let config: ProxyConfig = toml::from_str(&contents)?;
        config.validate()?;
        Ok(config)
    }

    pub(crate) fn http_port(&self) -> u16 {
        self.http_port.unwrap_or(80)
    }

    pub(crate) fn https_port(&self) -> u16 {
        self.https_port.unwrap_or(443)
    }

    pub(crate) fn body_limit_bytes(&self) -> u64 {
        self.body_limit_bytes.unwrap_or(25 * 1024 * 1024)
    }

    pub(crate) fn block_source_maps(&self) -> bool {
        self.block_source_maps.unwrap_or(true)
    }

    pub(crate) fn content_security_policy(&self) -> String {
        self.content_security_policy
            .as_deref()
            .unwrap_or(DEFAULT_CONTENT_SECURITY_POLICY)
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    }

    pub(crate) fn downstream_read_timeout_ms(&self) -> u64 {
        self.downstream_read_timeout_ms.unwrap_or(30_000)
    }

    pub(crate) fn downstream_write_timeout_ms(&self) -> u64 {
        self.downstream_write_timeout_ms.unwrap_or(30_000)
    }

    pub(crate) fn upstream_connect_timeout_ms(&self) -> u64 {
        self.upstream_connect_timeout_ms.unwrap_or(5_000)
    }

    pub(crate) fn upstream_total_timeout_ms(&self) -> u64 {
        self.upstream_total_timeout_ms.unwrap_or(15_000)
    }

    pub(crate) fn upstream_read_timeout_ms(&self) -> u64 {
        self.upstream_read_timeout_ms.unwrap_or(60_000)
    }

    pub(crate) fn upstream_idle_timeout_ms(&self) -> u64 {
        self.upstream_idle_timeout_ms.unwrap_or(60_000)
    }

    pub(crate) fn drain_timeout_ms(&self) -> u64 {
        self.drain_timeout_ms.unwrap_or(1_000)
    }

    fn validate(&self) -> anyhow::Result<()> {
        if self.routes.is_empty() {
            anyhow::bail!("proxy config requires at least one route");
        }

        for route in &self.routes {
            if route.domain.trim().is_empty() {
                anyhow::bail!("proxy route domain cannot be empty");
            }
            route
                .upstream
                .to_socket_addrs()
                .map_err(|e| anyhow::anyhow!("invalid upstream {}: {e}", route.upstream))?
                .next()
                .ok_or_else(|| {
                    anyhow::anyhow!("upstream {} resolved no addresses", route.upstream)
                })?;

            if route.cert_path.is_some() != route.key_path.is_some() {
                anyhow::bail!(
                    "route {} must set cert_path and key_path together",
                    route.domain
                );
            }

            for origin in &route.cors_allowed_origins {
                if origin.trim().is_empty() {
                    anyhow::bail!("route {} has an empty CORS origin", route.domain);
                }
                if origin == "*" {
                    anyhow::bail!("route {} must not use wildcard CORS", route.domain);
                }
                if !origin.starts_with("https://") {
                    anyhow::bail!(
                        "route {} CORS origin must be an HTTPS MedBrains-controlled domain: {}",
                        route.domain,
                        origin
                    );
                }
            }
        }

        for policy in &self.edge_policies {
            if !policy.prefix.starts_with('/') {
                anyhow::bail!("edge policy prefix must start with /: {}", policy.prefix);
            }
            if policy.prefix.trim().is_empty() {
                anyhow::bail!("edge policy prefix cannot be empty");
            }
            if let Some(methods) = &policy.allowed_methods {
                for method in methods {
                    if method.trim().is_empty() {
                        anyhow::bail!("edge policy {} has an empty method", policy.prefix);
                    }
                }
            }
            if let Some(upstream) = &policy.upstream {
                upstream
                    .to_socket_addrs()
                    .map_err(|e| anyhow::anyhow!("invalid upstream {upstream}: {e}"))?
                    .next()
                    .ok_or_else(|| anyhow::anyhow!("upstream {upstream} resolved no addresses"))?;
            }
        }

        Ok(())
    }
}

/// The policies every proxy has; a config's own `[[edge_policies]]` replace these by prefix.
pub(crate) fn default_edge_policy_configs() -> Vec<EdgePolicyConfig> {
    vec![
        edge_policy("/api/sync/", "outbox"),
        edge_policy("/api/outbox/", "outbox"),
        edge_policy("/api/client-errors", "telemetry"),
        edge_policy("/api/auth/", "api"),
        edge_policy("/api/", "api"),
        // The server's own sockets (the OPD token board, the counter display). They sort ahead
        // of `/ws`, so an edge-daemon override on `/ws` never takes them.
        edge_policy("/ws/queue", "websocket"),
        edge_policy("/ws/counter-display", "websocket"),
        edge_policy("/ws", "websocket"),
        edge_policy("/assets/", "assets"),
        edge_policy("/locales/", "static"),
        edge_policy("/favicon.ico", "static"),
        edge_policy("/manifest.json", "static"),
        edge_policy("/", "spa"),
    ]
}

/// A built-in policy: a prefix and its class, every limit left to the class defaults.
fn edge_policy(prefix: &str, class: &str) -> EdgePolicyConfig {
    EdgePolicyConfig {
        prefix: prefix.to_owned(),
        class: Some(class.to_owned()),
        upstream: None,
        body_limit_bytes: None,
        upstream_total_timeout_ms: None,
        upstream_read_timeout_ms: None,
        require_idempotency_key: None,
        retry_after_seconds: None,
        cache_control: None,
        block: None,
        allowed_methods: None,
    }
}

const PDF_CONTENT_SECURITY_POLICY: &str = "default-src 'none'; object-src 'self' blob:; style-src 'unsafe-inline'; frame-ancestors 'self'";

/// Returns true for public HIS routes whose HTML embeds the Cloudflare Turnstile widget.
fn is_turnstile_path(path: &str) -> bool {
    let p = path.split('?').next().unwrap_or(path);
    p == "/"
        || ["/login", "/enquire", "/book"].iter().any(|r| {
            p.strip_prefix(r)
                .is_some_and(|s| s.is_empty() || s.starts_with('/'))
        })
}

/// Choose the Content-Security-Policy for a proxied response. Inline PDFs
/// render via Chrome's internal `<embed>`, which `object-src 'none'` aborts
/// with `ERR_FILE_NOT_FOUND`; keep scripts blocked while allowing the viewer.
pub(crate) fn csp_for_response<'a>(
    path: &str,
    content_type: Option<&str>,
    default_csp: &'a str,
) -> &'a str {
    let is_pdf = content_type
        .map(str::trim)
        .is_some_and(|ct| ct.to_ascii_lowercase().starts_with("application/pdf"));
    if is_pdf {
        PDF_CONTENT_SECURITY_POLICY
    } else if default_csp == DEFAULT_CONTENT_SECURITY_POLICY && is_turnstile_path(path) {
        TURNSTILE_CONTENT_SECURITY_POLICY
    } else {
        default_csp
    }
}

const DEFAULT_CONTENT_SECURITY_POLICY: &str = concat!(
    "default-src 'self'; ",
    "base-uri 'self'; ",
    "object-src 'none'; ",
    "frame-ancestors 'self'; ",
    "script-src 'self' 'wasm-unsafe-eval'; ",
    "script-src-elem 'self'; ",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; ",
    "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com; ",
    "img-src 'self' data: blob: https:; ",
    "font-src 'self' data: https://fonts.gstatic.com; ",
    "connect-src 'self' https: wss:; ",
    "worker-src 'self' blob:; ",
    "frame-src 'self'; ",
    "form-action 'self'; ",
    "upgrade-insecure-requests"
);

const TURNSTILE_CONTENT_SECURITY_POLICY: &str = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com; script-src-elem 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https: wss:; worker-src 'self' blob:; frame-src 'self' https://challenges.cloudflare.com; form-action 'self'; upgrade-insecure-requests";

#[cfg(test)]
mod csp_tests {
    use super::{
        DEFAULT_CONTENT_SECURITY_POLICY as DEF, PDF_CONTENT_SECURITY_POLICY as PDF,
        TURNSTILE_CONTENT_SECURITY_POLICY as TS, csp_for_response,
    };

    #[test]
    fn pdf_responses_allow_inline_viewer_without_scripts() {
        let default_csp = "default-src 'self'; object-src 'none'";
        assert_eq!(
            csp_for_response("/a", Some("application/pdf"), default_csp),
            PDF
        );
        assert_eq!(
            csp_for_response("/book/h", Some("Application/PDF; charset=binary"), DEF),
            PDF
        );
        assert_eq!(
            csp_for_response("/a", Some("application/json"), default_csp),
            default_csp
        );
        assert_eq!(csp_for_response("/a", None, default_csp), default_csp);
        assert!(!DEF.contains("challenges.cloudflare.com"));
        for p in ["/", "/login", "/login?x=1", "/enquire/h", "/book/h"] {
            assert_eq!(csp_for_response(p, Some("text/html"), DEF), TS);
        }
        for p in ["/dashboard", "/patients/1", "/api/billing", "/login-admin"] {
            assert_eq!(csp_for_response(p, Some("text/html"), DEF), DEF);
        }
        assert_eq!(
            csp_for_response("/login", Some("text/html"), default_csp),
            default_csp
        );
    }
}
