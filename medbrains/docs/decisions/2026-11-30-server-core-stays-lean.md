---
date: 2026-11-30
title: medbrains-server-core's dependencies are allowlisted and its package tree has a ceiling
status: decided
area: ci
---
## What

`scripts/check_server_core_deps.py` (in `make check-all` and CI) fails when server-core gains a direct dependency that is not in `crates/medbrains-server-core/allowed-deps.txt` with a reason, or when its package tree passes `closure_ceiling`. Seeded from main on 2026-11-30: 37 dependencies, ceiling 474 packages. The tree is the `Cargo.lock` closure that `check_size_budgets.py` already uses for the kernel, so the check needs no cargo run. It is an upper bound, because the lock does not record which features are on. A drop passes and prints what dropped, so the files can be lowered. `--update` rewrites both files and leaves any new dependency with an empty reason, which fails until someone writes one. Running it to raise either number is the owner's call. ENGINEERING.md says what may live in server-core and what must go elsewhere: in the crate that uses it, or behind a trait in server-core implemented at the binary (#6348).

## Why

Most of the workspace's crates import server-core, so every dependency it takes is compiled by all of them. The AWS SDK, PDF/print and event delivery got in one by one, each cheap on its own, and every build paid for them. The owner asked for a rule so that it does not happen again.

## Rejected

A row in `scripts/size_budgets.json`. That ratchet fails on drops too, and this check should welcome a drop. A separate allowlist with reasons also shows in review why each dependency is there. `cargo metadata` or `cargo tree`: both need cargo and a resolved registry in the job, and the existing lock walk has already been proven on the kernel. Banning dependencies by name: it misses the next SDK, where an allowlist does not.
