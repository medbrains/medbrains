#!/usr/bin/env bash
# Installs the pinned cargo-nextest binary into ~/.cargo/bin on a GitHub runner, checked
# against its release sha256. Shared by ci.yml's Rust test build job and its four shards,
# which must run the same nextest that wrote the archive. Bump version and sha together.
set -euo pipefail
NEXTEST_VERSION=0.9.150
# sha256 of cargo-nextest-0.9.150-x86_64-unknown-linux-gnu.tar.gz, from the release.
NEXTEST_SHA256=b0959bc64232974224cf9fb22c915845398c0e8668fa7831eb5b43fb1eef781f
tgz="cargo-nextest-$NEXTEST_VERSION-x86_64-unknown-linux-gnu.tar.gz"
cd "$(mktemp -d)"
curl -fsSLO "https://github.com/nextest-rs/nextest/releases/download/cargo-nextest-$NEXTEST_VERSION/$tgz"
echo "$NEXTEST_SHA256  $tgz" | sha256sum -c -
mkdir -p "$HOME/.cargo/bin"
tar -xzf "$tgz" -C "$HOME/.cargo/bin" cargo-nextest
