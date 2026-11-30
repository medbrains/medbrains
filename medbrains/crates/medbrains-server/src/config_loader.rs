//! Loads `AppConfig` with figment, kept in the server crate so server-core
//! does not carry figment.

use crate::config::{AppConfig, ConfigError};

/// Reads the configuration: `config.toml` (if present), then the environment,
/// later wins; a key in neither takes its serde default. Figment is used here
/// only, so server-core does not carry it.
pub fn load_config() -> Result<AppConfig, ConfigError> {
    use figment::providers::{Env, Format, Toml};
    let raw = figment::Figment::new()
        .merge(Toml::file("config.toml"))
        .merge(Env::raw())
        .extract()
        .map_err(|e| ConfigError::Figment(e.to_string()))?;
    AppConfig::from_raw(raw)
}

#[cfg(test)]
mod tests {
    /// With the explicit defaults layer gone, a key in no source still takes
    /// the value it had: the serde default on `RawConfig`.
    #[test]
    fn a_key_in_no_source_takes_its_default() -> Result<(), Box<dyn std::error::Error>> {
        let raw = figment::Figment::new()
            .merge(("database_url", "postgres://localhost/x"))
            .extract()?;
        let cfg = crate::config::AppConfig::from_raw(raw)?;
        assert_eq!(cfg.bind_addr(), "0.0.0.0:3000");
        assert_eq!(cfg.cors_origin, "https://medbrains.localhost");
        assert_eq!(cfg.db_pool_max_connections, 20);
        assert_eq!(cfg.db_pool_min_connections, 5);
        assert!(cfg.gotenberg_url.is_none() && cfg.s3_bucket.is_none());
        Ok(())
    }
}
