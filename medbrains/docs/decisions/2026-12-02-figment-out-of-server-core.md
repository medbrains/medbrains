---
date: 2026-12-02
title: The server binary reads the configuration; server-core only validates it
status: decided
area: server
---
## What

`medbrains-server-core` no longer depends on `figment`. It keeps `AppConfig`, `ConfigError` and `RawConfig` (now public, deserialize-only) and turns a read `RawConfig` into an `AppConfig` with `AppConfig::from_raw`: the same checks, JWT pair and trusted-proxy parsing as before. The reading, `config.toml` then the environment with the environment winning, is `medbrains_server::read_config`, called once from `main.rs`. It is a function in the server's `lib.rs` rather than inline in `main`, because `main.rs` may not grow (`scripts/check_rust_size.py`) and the shell stays under its ceiling (`scripts/check_shell_size.py`). The explicit defaults layer is gone: every `RawConfig` field already had the same serde default, so a key in neither source resolves to the same value. Step 4 of the "lean server-core" plan, refs #6289.

Checked and kept in server-core: `medbrains-db-topology` (`AppState.topology` serves per-tenant reader and writer pools on the request path, and admin invalidates it; 7 packages, mostly `moka`), `medbrains-api-keys` (the auth middleware verifies API keys; adds only itself) and `axum-extra` with `cookie` (the auth cookies and step-up; adds only itself).

## Why

Figment and its TOML stack were compiled into every crate that imports server-core, though only the server binary reads a configuration. Server-core's package closure drops from 389 to 375, and `allowed-deps.txt` lowers its ceiling to match (the `medbrains-crypto`, `medbrains-outbox` and `medbrains-print` lines, already gone from the manifest, are deleted with it). Keeping `AppConfig` where it was leaves every reader of it, including the S3 client in #6348, unchanged.

## Rejected

Moving all of `config.rs` into `medbrains-server`: `medbrains-s3` (#6348) builds its client from `AppConfig`, and it cannot depend on the binary's crate. Cutting `medbrains-db-topology` by moving its trait: it is used at request time, saves 7 packages, and every test helper that builds `AppState` would change.
