---
date: 2026-12-01
title: E2E shards weigh each test of a parallel file by its own measured time
status: proposed
area: ci
---

## What

`scripts/e2e_shards.py` now reads a weight for each test of a parallel file
(`test.describe.configure({ mode: "parallel" })`) from `apps/web/e2e/timings.json`. The key is
`"<file> › <title path>"`, beside the existing per-file key. A test with no key of its own still
takes the file's mean, and serial files are planned as before, one unit per file.

The `timings` command writes those keys from the merged JUnit file. A testcase's time covers
every attempt, so a failure and its retry are counted.

This change ships in two steps, because the refreshed `timings.json` alone is about 1,200
changed lines, over the pull request size limit:

1. This PR changes the planner and the `timings` command. The committed `timings.json` has no
   per-test keys yet, so the plan stays byte for byte what it is today. I checked all six shards
   against `main`'s planner.
2. A data-only PR (`mechanical:`) then copies the `e2e-timings` artifact of the first full push
   after the merge over `timings.json`. That artifact already carries the per-test keys.

Same tests, same six shards, same jobs and check names.

## Why

The slowest shard set the wall time: 44 to 52 minutes, while the others took 22 to 37 (shard 4 on
all three runs). The planner's log said every shard held 69 worker-minutes, about 23 minutes each.

- Over half of the suite's worker time (52 to 54%) is failing attempts that run to their timeout
  and then retry. That time sits in a few tests of parallel files. In `role-access.spec.ts`, 7 of
  37 roles take about 11 minutes and the rest 1.5. The crawl's super_admin test takes 20 minutes.
  Weighed at the file's mean, where those tests landed was luck.
- The committed weights were also stale: 380 worker-minutes against 513 measured, and
  `role-access` at 24 minutes against 109.

I replayed each plan against the per-test times of a run it was not built from, scheduling each
shard on 3 workers. The weights were medians from the other two of three full pushes to `main`
(46568632164, 46561164980, 46559668746). Per-test seconds come from their `test-report`
artifacts and match the JUnit-derived `e2e-timings` to within 0.2 s per file. Max shard minutes:

| plan | 46568632164 | 46561164980 | 46559668746 |
|---|---|---|---|
| committed weights | 45 | 52 | 47 |
| refreshed per-file weights only | 45 | 47 | 44 |
| per-file + per-test weights (this change) | 38 | 42 | 39 |

The replay of the committed plan matches the observed run (32/27/21/45/31/33 against
32/26/20/41/31/33). So the 2026-11-22 reading, "the weights were wrong, not the method", no
longer holds: refreshing the weights alone leaves a 44 to 47 minute shard.

## Rejected

- **Refreshing `timings.json` only.** Measured above: it leaves the tail.
- **Per-test weights for serial files.** Their tests share a journey and keep their order
  (rejected 2026-11-19, still true).
- **`fullyParallel: true`.** It would split the serial journeys whose steps build on each other.
- **Placement that models Playwright's dispatch order** (to stop a long test from starting late).
  The remaining tail is the crawl's super_admin test starting last. That is a second change and
  needs its own measurement.
- **Not retrying quarantined tests, or shorter timeouts for them.** This is the next largest
  lever (about 265 worker-minutes a run), but it changes what the suite does, so it is the
  owner's call in its own PR.
