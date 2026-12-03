---
date: 2026-12-03
title: The release tag check finds the bump PR on main as well as on the release branch
status: decided
area: release-tooling
---

## What

`scripts/check_release_freeze.py tag <version> <branch>` now looks for the merged
`release:bump` PR for the version on `main` and on `<branch>`, and still requires exactly one,
HEAD's tree equal to that PR's merge-commit tree, and a green push CI run on HEAD.

`scripts/release.sh` runs pnpm through corepack when it is installed (the exact `packageManager`
version, 10.30.3), refuses with a clear line when the pnpm it would use is not 10.x, and runs
`pnpm install --frozen-lockfile` before the SDK tests when `node_modules` is missing.

## Why

Under MAIN FIRST (owner, 2026-11-30) every PR, the bump included, merges into `main`, and
`release/<x.y.z>` is cut from that merge commit only to tag. The check searched the release branch
alone, so `make release` always failed with "found none"; v3.35.7 (bump #6507) was tagged by hand.
With the fix, the check passes on `release/3.35.7` and failed before it.

pnpm 11 ignores `pnpm.overrides`, which carries the security pins, and a machine with an older
global pnpm (9.x here) resolves differently. A fresh clone has no `node_modules`, so the SDK gate
failed with "vitest: command not found" rather than testing anything.

## Failure recorded

- What happened: `make release VERSION=3.35.7` failed on a correct release branch.
- Cause: the tag check searched for the bump PR with `--base <release branch>`, a rule from before
  MAIN FIRST.
- Fix: search `main` and the branch; the self-test pins the bases.

## Rejected

- Dropping the bump-PR rule: it is what proves no merge landed between the bump's CI and the tag.
- Accepting any number of bump PRs across the two bases: two matches means the title search is
  ambiguous, so it stays a refusal.
- Installing pnpm 10 globally from the script: it changes the operator's machine; corepack runs the
  pinned version without that.
