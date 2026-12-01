---
date: 2026-12-01
title: Run CircleCI's heavy Rust checks on main after each merge, not on release branches
status: decided
area: engineering
---
## What

CircleCI's `heavy-rust` workflow (clippy and tests) now runs only on `main`, after each merge. It no longer runs on `release/*` branches. GitHub's ci.yml stays the required gate on every PR.

## Why

Since main-first (2026-11-30) release branches are cut only to tag, and `release/3.35.3` was deleted, so the release-only filter left CircleCI running nothing. On 2026-12-01 four PRs that each passed alone broke main together (the server-shell size check). A post-merge run on main is an independent check that catches that within minutes, at the cost of one run per merge.

## Rejected

Running on every PR again: it duplicated GitHub's checks and spent credits (#6340). Keeping release-only: idle under main-first. Removing CircleCI: loses the independent second CI.
