---
date: 2026-12-05
title: The PDF renderer runs as an ordinary user through the Chromium snap launcher, with NoNewPrivileges off
status: decided
area: deploy
---

## What

The standalone kit sets up rustenberg itself (`deploy/standalone/install-rustenberg.sh` and
`rustenberg.service`), instead of copying the rustenberg repository's own installer. It:

- installs the Chromium snap, holds its refreshes, and refuses a version older than 131;
- runs the renderer as `rbpdf`, an ordinary user (uid 1000 or above) with no login shell and
  `loginctl enable-linger`, with `HOME=/home/rbpdf`, `XDG_RUNTIME_DIR=/run/user/<uid>` and
  `DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/<uid>/bus`;
- starts Chromium through `/usr/local/bin/chromium-snap`, a wrapper that execs
  `/snap/bin/chromium`;
- sets `NoNewPrivileges=false` on the unit and listens on `127.0.0.1` only;
- writes `GOTENBERG_URL` only after a test render returns a file starting `%PDF-`.

## Why

On a live Ubuntu 24.04 install (2026-12-03) PDF rendering failed three times over, in order:

1. The old unit pointed at the raw binary inside the snap. It needs the snap's glibc (2.42 or
   2.43); the host has 2.39, so it does not start outside the snap's runtime.
2. Through the launcher it still failed: the launcher runs `snap-confine`, which is setuid root,
   and under `NoNewPrivileges=true` the kernel ignores the setuid bit.
3. snapd refuses to run a snap for a system user (uid below 1000), and tracks the process
   through the user's systemd instance, which needs linger for a user that never logs in.

`NoNewPrivileges=false` is the one weakening. It lets `snap-confine` gain root only so that it
can confine the browser under the snap's AppArmor profile and seccomp filter, which is the
isolation that applies to it. The renderer itself runs as a user that owns nothing else, takes
requests only from loopback, and `PrivateTmp` stays on. The wrapper is needed because snap picks
the app to run from `argv[0]`: a caller that resolves the `/snap/bin/chromium` symlink starts
`/usr/bin/snap` itself, whose own command line refuses the browser's flags.

The render check gates `GOTENBERG_URL` because a URL pointing at a renderer that does not render
fails every print with a connection error, which is worse than the clean "not configured".

## Rejected

- The raw binary inside the snap (`/snap/chromium/current/usr/lib/chromium-browser/chrome`): the
  glibc mismatch above.
- Keeping `NoNewPrivileges=true`: the launcher cannot start under it.
- A system user (`medbrains` or a new `--system` one): snapd refuses it.
- Pointing snapd at `/var/lib` homes (`snap set system homedirs`): it changes snapd for every
  snap on the host, and the uid refusal remains.
- A Chromium deb or a pinned Playwright build: Ubuntu 24.04 has no Chromium deb, and a
  downloaded browser is one more unsigned binary for the kit to verify and update.
- Copying the rustenberg repository's `deploy/install.sh`: it downloads from a private bucket and
  carries the broken unit; the kit already ships the binary.
