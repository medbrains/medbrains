---
date: 2026-12-11
title: "Failure: adminPanel.test.tsx timed out at 5s on busy CI runners"
status: decided
area: ci
---

## What

Give the double-mount persistence test in `medbrains/apps/web/src/layouts/adminPanel.test.tsx` (`starts closed, opens to its screens, and stays open for this person`) an explicit `15_000` ms Vitest timeout.

## Why

The test mounts the full `AppLayout` tree twice (`openAdmin()`, clicks `Advanced`, unmounts, and mounts `openAdmin()` again) inside jsdom while 419 web test files contend for 2 vCPUs on GitHub Actions. Under normal CI load it repeatedly hit Vitest's default `5_000` ms timeout on unrelated PRs (`#6805`, `#6806`, `#6852`), blocking merges on a false failure.

## Rejected

- Raising Vitest's global `testTimeout` for all 2,100+ web tests: that would hide genuinely slow unit tests across the rest of the suite.
- Skipping the second `openAdmin()` mount: verifying that the `Advanced` toggle persists across remounts is the core behaviour under test.
