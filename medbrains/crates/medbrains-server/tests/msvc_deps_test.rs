//! Regression test ensuring `medbrains-server/Cargo.toml` keeps core dependencies
//! unconditional so Windows MSVC builds compile.

/// Ensures core server dependencies precede the non-MSVC jemallocator table.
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
