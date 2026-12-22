//! # medbrains-server
//!
//! The server shell: [`read_config`] reads the configuration, `main.rs` builds
//! `AppState` and mounts the routers. Config, state, errors and middleware live
//! in `medbrains-server-core`, re-exported below. The shell only shrinks
//! (docs/architecture/MODULE-BRICKS.md).

pub mod actions;
pub mod bricks;
pub mod event_tokens;
pub mod preflight;
pub mod preflight_ai;
pub mod preflight_error_tracking;
pub mod routes;
pub mod secret_backend;
pub mod services;
pub mod storage_archive;
pub mod worker_pool;

// Shared server foundation — moved to `medbrains-server-core` and re-exported here
// so `crate::error`, `crate::state`, `crate::middleware`, … keep resolving across
// the ~189 route modules.
pub use medbrains_authz_gate as authz_patient;
pub use medbrains_oauth::oauth;
pub use medbrains_server_core::{
    clinical_credential, config, error, hospital_time, middleware, pagination, s3_presign, state,
    tenant_config, validation,
};
pub use medbrains_signing::signing;
pub use medbrains_workflow::{events, orchestration};

/// Reads and validates the server configuration.
///
/// `config.toml` if present, then the environment (later wins); a key in
/// neither takes its `RawConfig` serde default. Lives here so figment stays
/// out of every crate that imports server-core.
///
/// # Errors
/// An unreadable source, or a value [`config::AppConfig::from_raw`] refuses.
pub fn read_config() -> Result<config::AppConfig, config::ConfigError> {
    use figment::providers::{Env, Format, Toml};
    let raw = figment::Figment::from(Toml::file("config.toml"))
        .merge(Env::raw())
        .extract()
        .map_err(|e| config::ConfigError::Figment(e.to_string()))?;
    config::AppConfig::from_raw(raw)
}

#[cfg(test)]
mod msvc_deps_tests {
    /// Ensures core server dependencies stay unconditional so Windows MSVC builds compile.
    #[test]
    fn core_dependencies_precede_non_msvc_target_table() {
        let manifest = include_str!("../Cargo.toml");
        let target_idx = manifest
            .find("[target.'cfg(not(target_env = \"msvc\"))'.dependencies]")
            .unwrap_or(manifest.len());
        let deps_prefix = &manifest[..target_idx];
        for dep in [
            "axum =",
            "tokio =",
            "sqlx =",
            "serde =",
            "medbrains-outbox =",
        ] {
            assert!(
                deps_prefix.contains(dep),
                "expected `{dep}` in unconditional [dependencies] before non-MSVC target table"
            );
        }
    }
}
