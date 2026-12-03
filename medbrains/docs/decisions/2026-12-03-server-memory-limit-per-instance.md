---
date: 2026-12-03
title: Two servers on one machine each get an absolute MemoryMax through systemctl set-property
status: decided
area: deploy
---

## What

`medbrains-server.service` keeps `MemoryMax=40%`, right for one server per machine. When a
second server runs on the same box (hospital 2 beside hospital 1, owner 2026-12-03), each unit
gets an absolute limit with `systemctl set-property <unit> MemoryMax=<size>`, about half the RAM
in total (900M each on 4 GB). Documented in `deploy/standalone/README.md`.

## Why

Two servers at 40% each take 80% of RAM before PostgreSQL (two clusters), the proxy and the edge,
and the kit sets up no swap. `set-property` is systemd's own per-unit override: it applies without
a restart and lives in `/etc/systemd/system.control/`, so re-running `install.sh` (which copies the
unit file again) keeps it.

## Rejected

- **Reading the limit from the env file**: systemd does not expand environment variables in
  resource directives such as `MemoryMax`, so this needs a generated drop-in and installer code.
- **A templated `medbrains-server@.service`** (gap G5): the right end state for many instances,
  but it changes every unit and the deploy pipeline; too big for the first second hospital.
- **Lowering the default for everyone**: a one-server machine would lose headroom for no reason.
