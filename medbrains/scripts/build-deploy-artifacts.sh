#!/usr/bin/env bash
# Build everything the standalone/attach host actually runs.
#
# One script, two callers: `make build-starter` and terraform's
# null_resource.build. They used to be separate code paths, which is how a
# green `make build` could produce nothing at all while terraform happily
# shipped whatever binaries were left on disk from the day before.
#
# Only what the host runs is built here. The mobile and desktop apps in
# apps/ are not deployed to this host and are not this script's business.
set -euo pipefail

REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
TARGET="${STARTER_TARGET:-aarch64-unknown-linux-gnu}"
# jemalloc builds with autoconf, which takes macOS ar and ranlib unless told; they index the
# Linux objects as Mach-O and the link then fails with undefined _rjem_* symbols.
export AR="zig ar" RANLIB="zig ranlib"
# Rust 1.101 passes `-mfix-cortex-a53-843419` on aarch64-unknown-linux-gnu, which Zig 0.15 rejects.
export CARGO_ZIGBUILD_ZIG_COMMAND="$REPO_ROOT/scripts/zig-cc-wrapper.sh"

cd "$REPO_ROOT"

# Linking medbrains-server opens every object file at once — 503 of them, plus
# the static libraries beside them. macOS ships a soft limit of 256 open files
# in many shells, and the link then dies with:
#
#   error: failed to open object ...rcgu.o: ProcessFdQuotaExceeded
#
# which reads like a corrupt build rather than a shell setting. Worse, it is
# not reproducible: the same command succeeds from a terminal whose limit
# happens to be higher, so whether the deploy works depends on which window
# it was started from. Raise it here so the script does not inherit that.
#
# Only ever raises, never lowers, and a shell that refuses is not fatal —
# the link may still fit under whatever limit is already in force.
# "unlimited" is not a number: leave it alone rather than compare it.
soft_files="$(ulimit -Sn)"
if [[ "$soft_files" =~ ^[0-9]+$ ]] && (( soft_files < 4096 )); then
    ulimit -n 8192 2>/dev/null || ulimit -n "$(ulimit -Hn)" 2>/dev/null || true
fi

say() { printf '    %s\n' "$*"; }

# The release error reports carry (crates/medbrains-error-tracking), baked into
# the server at compile time. The same string vite.config.ts bakes into the web
# bundle — the commit, "+local" when crates/apps/packages have uncommitted
# changes — so a deploy's server and browser errors land on one release.
MEDBRAINS_RELEASE="$(git rev-parse --short=12 HEAD 2>/dev/null || echo unknown)"
if [[ -n "$(git status --porcelain -- crates apps packages 2>/dev/null)" ]]; then
    MEDBRAINS_RELEASE="$MEDBRAINS_RELEASE+local"
fi
export MEDBRAINS_RELEASE

echo "==> building server binaries (target=$TARGET, release=$MEDBRAINS_RELEASE)"
for spec in "medbrains-server:medbrains-server" \
            "medbrains-server:medbrains-archive" \
            "medbrains-proxy:medbrains-proxy"; do
    pkg="${spec%%:*}"; bin="${spec##*:}"
    say "$bin"
    cargo zigbuild --release --target="$TARGET" -p "$pkg" --bin "$bin"
done

# medbrains-edge-app is a library crate here — no main.rs, and git history has
# never held one. The install side already skips the edge unit when the binary
# is absent; requiring it on the build side stopped the build before it ever
# reached the SPA. Build it if it ever appears, carry on if it hasn't.
if cargo metadata --no-deps --format-version 1 | grep -q '"name":"medbrains-edge-app"'; then
    say "medbrains-edge"
    cargo zigbuild --release --target="$TARGET" -p medbrains-edge-app --bin medbrains-edge
else
    say "medbrains-edge — not in the workspace, skipping"
fi

# rustenberg — the PDF renderer, in its own repository.
#
# MedBrains has a hard runtime dependency on it: GOTENBERG_URL in
# /etc/medbrains/env points at 127.0.0.1:3001, and every server-side render
# goes through it. Nothing in this repository built, shipped or restarted it,
# so it existed on the hospital host only because somebody installed it by
# hand. Rebuild that host and terraform faithfully restores MedBrains, then
# every PDF fails with a connection error — worse than the clean "not
# configured" you would get if the variable were simply absent.
#
# Same toolchain, same target, so it costs one more zigbuild. Built when the
# source is present and skipped when it is not, exactly as medbrains-edge is:
# a checkout without the sibling repository must still produce a deploy.
RUSTENBERG_SRC="${RUSTENBERG_SRC:-$REPO_ROOT/../../rustenberg}"
if [[ -f "$RUSTENBERG_SRC/Cargo.toml" ]]; then
    echo "==> building rustenberg (target=$TARGET)"
    say "source: $RUSTENBERG_SRC"
    ( cd "$RUSTENBERG_SRC" && cargo zigbuild --release --target="$TARGET" )
    # Into the deploy kit rather than beside the MedBrains binaries. The kit
    # directory is uploaded whole, so rustenberg travels with it and needs no
    # provisioner of its own — which matters because a terraform `file`
    # provisioner cannot be made conditional, and a checkout without the
    # sibling repository must still deploy.
    install -m 0755 "$RUSTENBERG_SRC/target/$TARGET/release/rustenberg" \
        "$REPO_ROOT/deploy/standalone/rustenberg"
    # Its setup is this kit's own install-rustenberg.sh, not the rustenberg repo's.
    say "rustenberg $(du -h "$REPO_ROOT/deploy/standalone/rustenberg" | cut -f1)"
else
    say "rustenberg — no source at $RUSTENBERG_SRC, skipping (PDF rendering will not be installed)"
fi

echo "==> building the web SPA"
pnpm --filter "@medbrains/types" \
     --filter "@medbrains/utils" \
     --filter "@medbrains/schemas" \
     --filter "@medbrains/api" \
     --filter "@medbrains/stores" \
     --filter "@medbrains/expressions" \
     --filter "@medbrains/crdt" build
# The website (repo-root website/) is the app's landing page: the web build
# copies it in and the server answers / with it. Sign-in stays on this host.
(cd "$REPO_ROOT/../website" && pnpm install --frozen-lockfile && PUBLIC_SIGN_IN_URL=/login pnpm build)
pnpm --filter @medbrains/web exec vite build
# The user guide, served by the app at /help (apps/docs).
pnpm --filter @medbrains/web run build:help

# Ship the SPA as one file, not 1,571.
#
# Terraform's file provisioner uploads a directory entry by entry over SCP,
# one round trip each. Over a direct LAN connection that is merely wasteful;
# over an SSM tunnel, where every round trip carries real latency, it turns a
# 59 MB directory into a transfer slow enough that operators conclude the
# deploy has hung and kill it. That is not hypothetical — it is what happened
# on 5 September, and the deploy was cancelled four minutes in with the
# binaries already uploaded and nothing installed.
#
# One compressed archive is one round trip, and it travels smaller.
echo "==> packing the SPA"
rm -f apps/web/dist.tgz
tar -czf apps/web/dist.tgz -C apps/web/dist .
say "dist.tgz $(du -h apps/web/dist.tgz | cut -f1) (from $(du -sh apps/web/dist | cut -f1), $(find apps/web/dist -type f | wc -l | tr -d ' ') files)"

# A build that reports success having produced nothing is the exact failure
# this script exists to prevent, so check rather than assume.
echo "==> verifying artefacts exist"
missing=0
for f in "${CARGO_TARGET_DIR:-target}/$TARGET/release/medbrains-server" \
         "${CARGO_TARGET_DIR:-target}/$TARGET/release/medbrains-archive" \
         "${CARGO_TARGET_DIR:-target}/$TARGET/release/medbrains-proxy" \
         "apps/web/dist/index.html" \
         "apps/web/dist/home.html"; do
    if [[ -e "$f" ]]; then
        say "ok      $f"
    else
        say "MISSING $f"
        missing=1
    fi
done
[[ "$missing" == "0" ]] || { echo "ERROR: build finished but artefacts are missing."; exit 1; }

echo "==> build OK"
