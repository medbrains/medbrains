---
date: 2026-12-27
title: Filter -mfix-cortex-a53-843419 via zig-cc-wrapper.sh for ARM64 cargo-zigbuild under Rust 1.101
status: decided
area: ci
---

## What

1. Add `medbrains/scripts/zig-cc-wrapper.sh` to strip `-mfix-cortex-a53-843419` from arguments forwarded to `zig` when invoked via `CARGO_ZIGBUILD_ZIG_COMMAND`.
2. Wire `CARGO_ZIGBUILD_ZIG_COMMAND` into `.github/workflows/release.yml` (`build-backend`), `medbrains/Makefile` (`build-appliance-arm64`, `os-image`), and `medbrains/scripts/build-deploy-artifacts.sh`.

## Why

- After upgrading the Rust toolchain to `1.101.0` (#7230), `rustc` unconditionally passes `-mfix-cortex-a53-843419` to the C/linker driver when cross-compiling for `aarch64-unknown-linux-gnu`.
- Zig `0.15.2`'s Clang driver rejects that option (`Unknown Clang option: '-mfix-cortex-a53-843419'`), breaking `cargo zigbuild --target=aarch64-unknown-linux-gnu` even with `cargo-zigbuild 0.24.0` and `-C target-cpu=neoverse-n1`.
- Filtering the flag in one shared wrapper keeps all ARM64 release tags, OS image builds, and starter deploy artifacts working cleanly without touching individual crate build scripts or downgrading Rust/Zig.

## Rejected

- Downgrading Rust back to `1.100.x`: loses `trim-paths = "object"` and `#[optimize(size)]` shipped in #7230 and #7235.
- Switching ARM64 builds to Docker/QEMU or `cross`: explicitly forbidden by `ENGINEERING.md` (`cargo-zigbuild` is the sole cross-compile path).
