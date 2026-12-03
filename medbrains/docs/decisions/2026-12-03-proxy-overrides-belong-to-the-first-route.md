---
date: 2026-12-03
title: A proxy edge-policy upstream override serves only the first route's host
status: decided
area: deploy
---

## What

In `medbrains-proxy`, an `[[edge_policies]]` entry with `upstream` (the edge sync daemon on
`/ws`, the ICD sidecar on `/icd/`) applies only to the first `[[routes]]` host. Every other host
sends every path, websockets included, to its own route upstream. The server's own sockets,
`/ws/queue` (OPD token board) and `/ws/counter-display`, are built-in policies with no override,
so they reach the server on every host; a config without them gets them from the defaults.

A Host with no route is refused with 421 on port 80 as well as 443. Port 80 used to redirect it
to the first route, so a new hospital's name pointed at the box opened the other hospital's
site. The TLS certificate for an unknown SNI is still the first route's (one certificate, G3).

## Why

Hospital 2 runs on the same box and proxy as hospital 1 (owner, 2026-12-03). Overrides were
global, so hospital 2's token board socket went to hospital 1's edge daemon, which is another
hospital's service. The same override sent hospital 1's own `/ws/queue` to the edge daemon,
which does not serve it, so the token board never updated live there either. The first route
is already the install's own hospital: it is the default route and the TLS route, and
`install.sh` renders the overrides with it.

## Rejected

- **A `domain` key on each policy**: explicit, but a config without it would still be global,
  so the unsafe case stays the default; and live configs would need editing to become safe.
- **Refusing to start when an override has no domain**: safe, but the next proxy update would
  take hospital 1 down until its `proxy.toml` was edited by hand.
- **Removing the `/ws` override from the template only**: fixes the token board, but leaves
  `/icd/` and any later override crossing hospitals, and does not reach live configs.
