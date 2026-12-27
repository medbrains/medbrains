#!/usr/bin/env bash
# Wrapper for `CARGO_ZIGBUILD_ZIG_COMMAND` when cross-compiling for ARM64 under
# Rust 1.101+ and Zig 0.15.x.
#
# rustc 1.101 passes `-mfix-cortex-a53-843419` to the linker for
# `aarch64-unknown-linux-gnu`, which Zig 0.15's Clang driver rejects with
# `Unknown Clang option: '-mfix-cortex-a53-843419'`. Filtering that flag out
# here keeps `cargo zigbuild` working on both arm64 and x86-64 without patching
# individual crate build scripts.
set -euo pipefail

args=()
for arg in "$@"; do
    if [[ "$arg" == "-mfix-cortex-a53-843419" ]]; then
        continue
    fi
    args+=("$arg")
done

exec "${ZIG_BIN:-zig}" "${args[@]}"
