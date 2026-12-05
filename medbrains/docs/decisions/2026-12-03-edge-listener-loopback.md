---
date: 2026-12-03
title: The edge sync listener binds loopback only; devices reach it through the proxy's TLS
status: decided
area: security
---

## What

`medbrains-edge` (apps/edge) binds its sync WebSocket to `127.0.0.1:7811` when `listen` is
absent, and refuses to start when `listen` is any non-loopback address (`0.0.0.0`, `[::]`, a LAN
IP), with an error that names the proxy path. Devices connect to `wss://<host>/ws`; the front
proxy terminates TLS (rustls + aws-lc-rs, hybrid X25519MLKEM768) and forwards `/ws` to the
listener, as `PingoraProxy.toml.tmpl` and `infra/local/pingora-dev.toml` already do. Per the
2026-12-03 proxy decision, that override serves only the first route's host, so the edge daemon
stays the install's own hospital's.

## Why

The PQC inventory (#6552, `docs/security/PQC-MIGRATION-PLAN.md`) found the listener accepting a
plain WebSocket on `0.0.0.0:7811`, while its doc comment said WSS. The binary ships in releases,
so a box configured that way carried clinical sync frames in clear on the ward LAN. The listener
has no TLS of its own, so the only safe network-facing form is behind the proxy that does.
Refusing to start is the fail-safe default: an operator sees the error at install, not a breach
later.

## Rejected

- **An opt-in flag that allows a network bind**: without TLS on the listener the flag could only
  mean "serve plaintext on the LAN", which is the bug. An opt-in returns only together with
  direct TLS.
- **Direct TLS on the listener (rustls on :7811)**: workable, and the owner may choose it later
  for edge boxes that run without a proxy. It adds a second certificate and TLS stack to keep
  current; the proxy already has both, with the hybrid PQ key exchange.
- **Warning and serving anyway**: a log line nobody reads does not protect the traffic.

**Follow-up, not rejected:** mDNS still announces the listener's port when `mdns_enabled` is on (default), which is now
unreachable from the LAN; the standalone and dev configs already turn it off. Announcing the
proxy's port, or dropping the announcement, is a separate change.
