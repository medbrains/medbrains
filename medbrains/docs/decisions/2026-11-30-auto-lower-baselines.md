---
date: 2026-11-30
title: Check baselines lower themselves after a merge; only the owner raises one
status: proposed
area: ci
---
## What

A ratchet check passes when its count goes down. After every push to main,
`.github/workflows/lower-baselines.yml` runs `medbrains/scripts/lower_baselines.py`, which runs
each ratchet's own update and then judges the result itself: every count equal or lower, no new
entry. A baseline that breaks either rule is put back as it was and the run fails. What fell goes
to a "Lower check baselines" PR (labels `ai-authored`, `needs-owner-review`); nothing merges
without the owner. `--self-test` proves a drop is kept and a rise or a new entry is undone.

Covered now: kernel boundary (`crates/medbrains-kernel/boundary.txt`), size budgets
(`scripts/size_budgets.json`), shell size, web brick imports and Rust size (`--tighten`).
`check_kernel_boundary.py` and `check_size_budgets.py` used to fail on an improvement until
someone ran `--update`; they now pass and print the drop. A new crate with no row in `boundary.txt`
still fails until `--update` records it in the same PR, because the lowerer refuses a new entry and
would otherwise block every later lowering. Each run closes the older lowering PRs first, drop or
not, so a PR measured against an older main never lingers to put back numbers main no longer meets.

Not done yet, still failing on an improvement: `check_ui_slop.py`, `check_raw_key_bytes.py`,
`check_clippy_tests.py` (needs clippy output), `check_soft_delete_filter.py` (fixed entries),
`check_brick_edges.py` (gone edges, hand-edited). Not in the updater yet: those five,
`check_web_size.py --tighten` (needs biome from `node_modules`), `check_query_fallbacks.py`,
`check_query_in_loop.py`, `check_ui_seam.py`, root `scripts/check_tenant_leak.py` and
`check_runtime_sqlx.py`, which already pass on a drop.

## Why

The owner asked (2026-11-30): manual `--update` runs for the kernel boundary and size budgets
were costing a round trip on PRs that only made things better. The old rule existed so freed room
could not be silently refilled; the after-merge PR closes that room within one merge, and the
updater cannot widen anything.

## Rejected

Letting each PR's CI commit the lowered baseline: CI would push to contributor branches. Trusting
each script's `--update` to never raise: several (`check_ui_slop.py`, `check_web_size.py --update`)
write today's numbers as they are, so the guard is independent of them. Auto-raising anything.
