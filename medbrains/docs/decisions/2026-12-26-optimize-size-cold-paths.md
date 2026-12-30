---
date: 2026-12-26
title: Optimize cold-path crates and startup/migration/seeder entrypoints for size under Rust 1.101
status: decided
area: performance
---

## What

1. Apply Rust 1.101's stabilized `#[optimize(size)]` attribute to cold-path bootstrap, route-registration, CLI, migration, and seeder functions whose parent crates otherwise stay at `opt-level = 3`:
   - `medbrains-server`: `routes::build_router`, `routes::portal_router::{router, store_router}`, `bin/medbrains-archive::main`
   - `medbrains-db-migrations`: `run`, `pending`
   - `medbrains-seed`: `seed_canonical_fixtures_for_tenant`, `seed_tenant`, `run_seed`, `seed_everything`, `reconcile_built_in_roles`
2. Add `[profile.release.package.<crate>] opt-level = "s"` in `medbrains/Cargo.toml` (inherited by `release-appliance`) for 9 pure cold-path crates: `medbrains-seed`, `medbrains-setup`, `medbrains-print-data`, `medbrains-reports`, `medbrains-mrd`, `medbrains-history-import`, `medbrains-catalog-import`, `medbrains-onboarding`, and `medbrains-documents-render`.

## Why

- `medbrains-server` links ~130 workspace crates (~178 MiB `__TEXT` in `--release` on arm64 macOS). One-time startup wiring, seeders, onboarding wizards, batch importers, and PDF/report assembly are never on the hot request path, yet compiling them at `opt-level = 3` aggressively inlines and unrolls cold code into the shared instruction segment.
- Measured on macOS arm64 (`--release`, `lto = "thin"`, `codegen-units = 1`, `strip = true`, `trim-paths = "object"`): executable `__TEXT` shrank from `187,432,960` to `186,220,544` bytes (**-1,212,416 bytes / -1.16 MiB**). Under `panic = "unwind"`, total Mach-O file size moved from `195,233,296` to `196,165,920` bytes (+0.89 MiB) due to additional non-inlined function metadata in `__LINKEDIT`/`__DATA_CONST`; hot request, auth, crypto, and clinical crates remain at `opt-level = 3`.
- Confirmed `trim-paths = "object"` from #7230 scrubs host worktree and home paths to `0` occurrences in the release binary.

## Rejected

- Setting `opt-level = "s"` globally on `[profile.release]`: degrades throughput on hot JSON, Axum routing, Argon2id, and crypto paths.
- Putting `#![optimize(size)]` at crate root: Rust 1.101 only allows `#[optimize(size)]` on functions, not crates, so crate-wide size optimization uses Cargo `[profile.release.package.<crate>]` overrides.
- Applying `#[optimize(size)]` to `medbrains-server/src/main.rs` (`main`): `main.rs` is at its `check_rust_size.py` line ceiling (`file_lines: 772`), so annotating it without refactoring `main.rs` would violate the size ratchet.
