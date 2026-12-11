---
date: 2026-12-11
title: Hold Android on Compose BOM 2026.09.00 and Material3 1.5.0 until compileSdk 37.1 is stable
status: decided
area: android
---

## What

Keep `medbrains/apps/android/gradle/libs.versions.toml` pinned on Compose BOM `2026.09.00`
(Compose `1.12.1`) and Material3 `1.5.0` stable with `compileSdk = 37` (AGP `9.5.3`, Kotlin
`2.4.21`) until `compileSdk 37.1` is generally stable in Gradle and GitHub Actions CI
(MB-224). Revisit in a dedicated SDK upgrade PR once `37.1` exits preview and resolves
cleanly under `scripts/check_android_stable_versions.py`.

## Why

Newer Compose BOMs (`2026.11.01` / Compose `1.13.0`+) and Material3 `1.6.0-alpha*` require
`compileSdk 37.1`. That mismatch broke `main` on 2026-12-02 via Dependabot `#6424` (see
`docs/DECISIONS.md`). Clinical Android apps must ship only stable libraries, and
`make check-android-stable` rejects alpha, beta, RC, milestone, dev, or snapshot artifacts
in the version catalogue and lockfiles.

## Rejected

- **Moving to preview `compileSdk 37.1` now:** adds unstable SDK toolchain churn to CI and
  developer workstations with no clinical feature need.
- **Allowing Material3 `1.6.0-alpha*` past `check_android_stable_versions.py`:** breaks our
  stable-only policy for hospital mobile and TV binaries.
- **Freezing unrelated Android dependencies:** AGP, Kotlin, OkHttp, and CameraX continue to
  receive stable updates normally.
