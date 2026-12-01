//! # medbrains-server
//!
//! The server shell: `main.rs` reads the configuration (figment, `config.toml`
//! then the environment), builds `AppState` and mounts the routers. Config,
//! state, errors and middleware live in `medbrains-server-core`, re-exported
//! below. The shell only shrinks (docs/architecture/MODULE-BRICKS.md).

pub mod actions;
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
