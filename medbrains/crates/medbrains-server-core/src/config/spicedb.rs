//! The `SpiceDB` sidecar's settings: where it is and the key the server presents.

use super::{AppConfig, ConfigError};

/// The `SpiceDB` sidecar the server talks to, and the key it presents.
#[derive(Debug, Clone)]
pub struct SpiceDbConfig {
    pub endpoint: String,
    pub preshared_key: String,
}

impl AppConfig {
    /// The `SpiceDB` sidecar from `SPICEDB_ENDPOINT` / `SPICEDB_TOKEN`, or `None` when no endpoint
    /// is set and the Postgres backend serves. Resolved here so the server never reads a security
    /// setting from the environment itself.
    ///
    /// # Errors
    /// An endpoint without a non-blank `SPICEDB_TOKEN`.
    pub fn spicedb(&self) -> Result<Option<SpiceDbConfig>, ConfigError> {
        let Ok(endpoint) = std::env::var("SPICEDB_ENDPOINT") else {
            return Ok(None);
        };
        let token = std::env::var("SPICEDB_TOKEN").ok();
        let preshared_key = spicedb_preshared_key(token, &self.environment)?;
        Ok(Some(SpiceDbConfig {
            endpoint,
            preshared_key,
        }))
    }
}

/// Requires a non-blank `SPICEDB_TOKEN` whenever `SPICEDB_ENDPOINT` is configured.
/// Local development scripts and `.env.example` pass `SPICEDB_TOKEN` explicitly so the
/// server binary never embeds a hardcoded fallback key.
///
/// # Errors
/// The token is missing or blank.
fn spicedb_preshared_key(token: Option<String>, environment: &str) -> Result<String, ConfigError> {
    token
        .filter(|t| !t.trim().is_empty())
        .ok_or_else(|| ConfigError::Invalid {
            key: "SPICEDB_TOKEN".to_owned(),
            reason: format!(
                "SPICEDB_ENDPOINT is set but SPICEDB_TOKEN is not (MEDBRAINS_ENV={environment}). \
                 Set SPICEDB_TOKEN to the SpiceDB preshared key, or unset SPICEDB_ENDPOINT to use \
                 the Postgres backend"
            ),
        })
}

#[cfg(test)]
mod tests {
    use super::{ConfigError, spicedb_preshared_key};

    #[test]
    fn an_endpoint_without_a_token_refuses_in_every_mode() {
        for (token, env) in [
            (None, "production"),
            (Some(String::new()), "production"),
            (Some("  ".to_owned()), "staging"),
            (None, "development"),
            (Some("  ".to_owned()), "development"),
        ] {
            assert!(
                matches!(
                    spicedb_preshared_key(token, env),
                    Err(ConfigError::Invalid { ref key, .. }) if key == "SPICEDB_TOKEN"
                ),
                "{env}"
            );
        }
    }

    #[test]
    fn a_set_token_is_used_in_every_mode() {
        for env in ["production", "development"] {
            assert!(
                matches!(spicedb_preshared_key(Some("k3y".to_owned()), env), Ok(k) if k == "k3y")
            );
        }
    }
}
