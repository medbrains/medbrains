---
date: 2026-12-03
title: A CI guard keeps TLS post-quantum, with a dated allowlist for upstream ring users
status: decided
area: security
---

## What

`scripts/check_pq_tls.py` (`make check-pq-tls`, CI "Audit checks") reads `cargo metadata` and
fails when a built package turns on rustls's `ring` feature through any chain of features, unless
`scripts/pq_tls_allowlist.txt` names it with a reason and an unexpired date; also on
`rustls::crypto::ring` in our source and on the proxy losing its aws-lc-rs hybrid-first setup.
Day-one entries: sqlx and lettre (moved next), Pingora (ring linked, aws-lc-rs installed first),
iroh (no upstream provider choice, slice 1.5), the desktop updater (public signed downloads).

## Why

ring has no ML-KEM, so anything on it is open to harvest now, decrypt later. The front is already
hybrid (MB-113); one dependency line switching a provider feature loses it, and no review reliably
sees that. Expiry dates stop an exception from becoming permanent.

## Rejected

- Parsing `cargo tree -i ring`: shows who links ring, not who turned the provider on.
- cargo-deny `bans` on ring: Pingora, iroh and the updater pull it with no switch.
- The clippy job, which has crates cached: path-filtered, so an expired entry would not fire.
