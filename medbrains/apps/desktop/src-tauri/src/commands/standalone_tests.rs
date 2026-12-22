#![cfg(test)]

use std::fs;
use std::path::Path;

use super::standalone::{
    build_standalone_env, local_origin_for_port, pick_free_local_port, resolve_pg_tool,
    resolve_server_binary,
};

#[test]
fn picks_non_zero_loopback_port_and_origin() {
    let port = pick_free_local_port().unwrap_or(0);
    assert!(port > 0);
    let origin = local_origin_for_port(port).map(|u| u.to_string());
    assert_eq!(origin, Ok(format!("http://127.0.0.1:{port}/")));
    assert!(local_origin_for_port(0).is_err());
}

#[test]
fn builds_strict_loopback_manual_sync_env() {
    let env = build_standalone_env(Path::new("/tmp/c"), 41234, 54399, Some(Path::new("/tmp/w")));
    let has = |k: &str, v: &str| env.iter().any(|(ek, ev)| *ek == k && ev == v);
    assert!(has("HOST", "127.0.0.1") && has("PORT", "41234"));
    assert!(has("MEDBRAINS_ENV", "development"));
    assert!(has("OFFLINE_SYNC_MANUAL_ONLY", "true") && has("STATIC_DIR", "/tmp/w"));
    assert!(
        env.iter()
            .any(|(k, v)| *k == "DATABASE_URL" && v.contains("127.0.0.1:54399"))
    );
}

#[test]
fn resolves_bundled_server_binary_and_pg_tool() {
    let root = std::env::temp_dir().join(format!("mb-standalone-{}", std::process::id()));
    let bin = root.join("standalone").join(if cfg!(windows) {
        "medbrains-server.exe"
    } else {
        "medbrains-server"
    });
    let _ = fs::create_dir_all(bin.parent().unwrap_or(&root));
    let _ = fs::write(&bin, b"stub");
    assert_eq!(
        resolve_server_binary(Some(&root), None).as_deref(),
        Some(bin.as_path())
    );
    assert!(
        resolve_pg_tool(None, "pg_ctl")
            .to_string_lossy()
            .contains("pg_ctl")
    );
    let _ = fs::remove_dir_all(&root);
}
