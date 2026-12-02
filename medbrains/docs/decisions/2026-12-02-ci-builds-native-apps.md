---
date: 2026-12-02
title: CI builds the Android and iOS apps when their code or the Rust core changes
status: decided
area: ci
---
## What

Adds to the 2026-11-02 row in `DECISIONS.md` ("desktop and native apps are not in this CI yet").
`.github/workflows/ci.yml` gains two jobs, driven by its `changes` job:

- **Android build**: generates the UniFFI Kotlin bindings from a host debug build of
  `medbrains-edge-rn`, then `./gradlew assembleDebug testDebugUnitTest` over every module.
- **iOS build**: builds the core for the simulator into an xcframework with Swift bindings, runs
  `xcodegen`, builds the MedBrainsStaff and MedBrainsPatient schemes unsigned for the simulator,
  and runs the MedBrainsKit tests.

Each runs when its app tree, the shared assets it bundles (`packages/anatomy`, `alert-sounds`,
`privacy`), the core crates it binds (`medbrains-edge-rn`, `medbrains-offline-core`,
`medbrains-clinical-core`), the workspace `Cargo.toml`/`Cargo.lock`, the toolchain pin or `ci.yml`
changes. Skipped, a job counts as passing, so both can be required checks.

## Why

Failure that could recur: Dependabot #6424 moved Compose and Material3 to alphas and broke every
Android module, and every required check was green, because nothing required built the apps. The
only Android build (`Android coverage` in `sonarqube.yml`) went red and was not required.

## Rejected

- Building the native apps on every PR: macOS minutes cost several times Linux ones, and most PRs
  touch neither app nor the core.
- Building the core for every device ABI and the iOS device target: release.yml does that; a
  pull request needs to know the apps compile and their tests pass.
- Leaving it to the SonarQube coverage jobs: they build one Android module and test one Swift
  package, and a coverage job is the wrong thing to make required.
