---
date: 2026-12-11
title: Extend heapless advisory reachability ignores to 2027-02-15
status: decided
area: security
---

## What

Extend the time-boxed ignores in `medbrains/deny.toml` for `RUSTSEC-2026-0574` through
`RUSTSEC-2026-0582` (`heapless`) from `2026-12-19` to `2027-02-15` (MB-227). This aligns
their review date with the other upstream-blocked transitive ignores in `deny.toml`.
`heapless` `0.9.4` is already patched in `Cargo.lock`; only transitive `0.7.17` and `0.8.0`
remain ignored.

## Why

The initial 30-day window (recorded in `docs/DECISIONS.md` on 2026-11-19) expires on
`2026-12-19`, which would break `scripts/check_audit_ignores.py` in CI without an upstream
fix available. `postcard` `1.1.3` (pulled by `loro` and `iroh-relay`) still depends on
`heapless` `0.7.17`, and `loro-delta` `1.18.0` still depends on `heapless` `0.8.0`; neither
branch has a patched `heapless` release. Both parents call only `heapless::Vec` on byte or
CRDT element types whose `Drop` does not panic, so none of the unsound `pool`, `Deque`,
`IndexMap`, `SortedLinkedList`, `Spsc`, `HistoryBuf`, or panic-on-drop paths are reachable.

## Rejected

- **Dropping `loro` or `postcard`:** `loro` is our offline CRDT engine (`medbrains-edge`,
  `medbrains-edge-rn`) and `postcard` also enters through `iroh-relay`.
- **Forcing `heapless` 0.9 via `[patch.crates-io]`:** breaking API changes across majors
  0.7 → 0.8 → 0.9 prevent a drop-in patch.
- **Permanent ignores without an expiry:** `check_audit_ignores.py` requires an end date so
  we re-check upstream releases before `2027-02-15`.
