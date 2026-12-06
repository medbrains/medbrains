---
date: 2026-12-06
title: Lock the Android plugin classpath in buildscript-gradle.lockfile
status: decided
area: security
---

## What

The Android root project locks its plugin classpath (Android Gradle plugin 9.5.3, Kotlin
plugins 2.4.21) in `buildscript-gradle.lockfile`, and carries a `gradle.lockfile` stating it has
no dependencies of its own (`empty=`). `check_android_stable_versions.py` allows the two AGP
transitive build-tool artifacts `com.android.tools.build.jetifier:jetifier-core:1.0.0-beta10` and
`jetifier-processor:1.0.0-beta10` in `buildscript-gradle.lockfile` only: `1.0.0-beta10` is
jetifier's final upstream release, and neither artifact is ever packaged into an APK.

Failure and fix: this first landed on `release/3.33.3` only (#5692) and never reached main,
because that release branch was never brought into main. Found by the lost-fixes audit and
regenerated for today's plugin versions.

## Why

Every module builds with the root plugins, and their transitive versions were unpinned:
`allprojects { dependencyLocking }` does not reach the `buildscript` classpath.

## Rejected

`gradle/verification-metadata.xml` checksums for everything: stronger, but a large file to keep
current.

Not done here: the plugin classpath resolves guava 33.4.0-jre and Bouncy Castle 1.80.2, below
the versions `allprojects` raises other configurations to. The lock records them as they are;
raising them is its own change.
