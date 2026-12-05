#!/usr/bin/env bash
# Run rustenberg, the PDF renderer, on the Chromium snap, and point MedBrains at it only once it
# has rendered a real PDF. install.sh puts the binary in /usr/local/bin first.
#
# Ubuntu 24.04 ships Chromium only as a snap. Three things stop the obvious setup, each found on
# a live install (2026-12-03), in the order they appear:
#   1. The snap's chrome binary, started directly, needs the snap's glibc (2.42 or later), not
#      the host's 2.39. It has to start through the snap launcher.
#   2. The launcher runs snap-confine, which is setuid root, so it fails under NoNewPrivileges.
#   3. snapd refuses to run a snap for a system user (uid < 1000), and tracks the process through
#      the user's systemd instance. So the renderer runs as an ordinary, login-less user, rbpdf,
#      with linger.
#
# Idempotent: re-running rewrites the wrapper and the unit, restarts the renderer and checks it
# again. GOTENBERG_URL is written only after a render returns a PDF.
set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
ENV_FILE=/etc/medbrains/env
RB_USER=rbpdf
RB_URL=http://127.0.0.1:3001
# The oldest Chromium the renderer is run on; an older snap is refused, not tried.
MIN_CHROMIUM=131

# One indented progress line, as install.sh prints them.
say() { printf '    %s\n' "$*"; }
# Stop the install of the renderer with a reason; install.sh reports it and carries on.
fail() { echo "ERROR: $*" >&2; exit 1; }

command -v snap >/dev/null 2>&1 || fail "snapd is not installed; the renderer needs the Chromium snap."
snap list chromium >/dev/null 2>&1 || snap install chromium
# Held: a background refresh must not change how a signed document renders.
snap refresh --hold chromium >/dev/null
version="$(/snap/bin/chromium --version)"
major="$(grep -oE '[0-9]+' <<<"$version" | head -1)"
(( ${major:-0} >= MIN_CHROMIUM )) || fail "$version is older than Chromium $MIN_CHROMIUM."
say "$version (refreshes held)"

if ! id -u "$RB_USER" >/dev/null 2>&1; then
    useradd --create-home --home-dir "/home/$RB_USER" --shell /usr/sbin/nologin "$RB_USER"
fi
uid="$(id -u "$RB_USER")"
(( uid >= 1000 )) || fail "$RB_USER has uid $uid; snapd runs snaps only for uid 1000 and above."
loginctl enable-linger "$RB_USER"
systemctl start "user@$uid.service"

# snap picks the app to run from argv[0]. Started through this script, argv[0] stays
# /snap/bin/chromium even when the caller resolves that symlink to /usr/bin/snap, whose own
# command line would refuse the browser's flags.
printf '%s\n' '#!/bin/sh' 'exec /snap/bin/chromium "$@"' > /usr/local/bin/chromium-snap
chmod 0755 /usr/local/bin/chromium-snap

sed "s/@UID@/$uid/g" "$DEPLOY_DIR/rustenberg.service" > /etc/systemd/system/rustenberg.service
# A drop-in left by a hand fix would quietly override the unit above.
rm -f /etc/systemd/system/rustenberg.service.d/10-snap-launcher.conf
systemctl daemon-reload
systemctl enable rustenberg.service >/dev/null
systemctl restart rustenberg.service

for _ in $(seq 1 20); do
    curl -fsS -m 5 "$RB_URL/health" 2>/dev/null | grep -q '"status":"up"' && break
    sleep 3
done
listeners="$(ss -tlnH 'sport = :3001' | awk '{print $4}' | sort -u | tr '\n' ' ')"
if [[ "$listeners" != "127.0.0.1:3001 " ]]; then
    systemctl stop rustenberg.service
    fail "the renderer must listen on 127.0.0.1:3001 only; found: ${listeners:-nothing}"
fi

# The self-test: a real render, which needs the whole path (wrapper, launcher, user session).
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
printf '<!doctype html><meta charset="utf-8"><p>render check</p>' > "$tmp/index.html"
curl -s -m 60 -o "$tmp/out.pdf" -F "files=@$tmp/index.html;filename=index.html" \
    "$RB_URL/forms/chromium/convert/html" || true
if [[ "$(head -c 5 "$tmp/out.pdf" 2>/dev/null)" != "%PDF-" ]]; then
    journalctl -u rustenberg.service --no-pager -n 10 -o cat >&2 || true
    fail "the render check returned no PDF; GOTENBERG_URL left as it was."
fi
say "render check: PDF"

if ! grep -qx "GOTENBERG_URL=$RB_URL" "$ENV_FILE"; then
    sed -i '/^GOTENBERG_URL=/d' "$ENV_FILE"
    echo "GOTENBERG_URL=$RB_URL" >> "$ENV_FILE"
    say "GOTENBERG_URL=$RB_URL written; restarting medbrains-server"
    systemctl try-restart medbrains-server.service
fi
