---
date: 2026-12-01
title: The adapters that join two bricks live in medbrains-wiring, classed shell, not in the server crate
status: decided
area: architecture
---
## What

The four cross-brick adapters added on 2026-11-30 (OPD's prescribing lookup, the invoice-paid delivery release, the discharge pharmacy order, the camp dispense gate) moved verbatim, with their unit tests, from `medbrains-server/src/routes/` into a new crate, `medbrains-wiring`. Its one public function, `install_all()`, makes the same four `install_*` calls; `routes::build_router` calls it once, first thing. Every hook is a `OnceLock` set before any request is served, so installing all four at the top of `build_router`, instead of at four points inside it, changes nothing. Same functions, same transactions, same refusals.

`bricks/crates.txt` gives `medbrains-wiring` the `shell` class: it is part of the server's composition, only `medbrains-server` links it, and its job is to depend on several bricks, which `shell` is the only production class allowed to do. The server shell is back to 39,397 lines (from 39,723; ceiling 39,672), and the baseline is lowered.

New crate, so `scripts/size_budgets.json` `crates` goes 166 to 167 and `packages` 1258 to 1259, and `crates/medbrains-kernel/boundary.txt` gains `medbrains-wiring not_yet 0 -`. Both are raises and need the owner's yes.

## Why

The shell-size rule (docs/architecture/MODULE-BRICKS.md) failed on main after the four adapters landed in the server crate, and every open PR failed with it. The adapters must sit where both bricks are linked, but that does not have to be the server's own source. One crate for all of them means the next hook adds a file here, not shell lines.

## Rejected

- Giving the crate the `base` or `shared-health-service` class: both are forbidden from depending on bricks, so `check_brick_edges` would flag four new edges.
- A new class (`composition`) in `check_brick_edges.py`: more mechanism for the same rule `shell` already states.
- Putting each adapter in one of its two bricks: that is the brick-to-brick edge the hooks were made to remove.
- One wiring crate per pair of bricks: four tiny crates and four budget raises for 300 lines.
