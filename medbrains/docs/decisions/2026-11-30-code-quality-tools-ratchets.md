---
date: 2026-11-30
title: Code-quality tools land as ratchets, one pull request for all of them
status: decided
area: engineering
---
## What

Six tools join CI in one pull request (owner, 2026-11-30; Jira MB-171 to MB-178 under MB-161), each as a ratchet so no open pull request or release branch turns red:

- **cargo-machete** (MB-171): the 114 unused dependencies it found in 69 crates are removed; a new one fails. `medbrains-fuzz` lists its eight as ignored (its ASTM target compiles the bridge's source files, which machete cannot see).
- **actionlint and shellcheck** (MB-176), **typos** (MB-177, `_typos.toml` carries the clinical and Indian words) and **knip** (MB-175, `medbrains/knip.json`, apps/web and packages/*): the findings of the day are counted per file and rule in `medbrains/scripts/lint_baselines/`; `medbrains/scripts/lint_ratchet.py` fails any count above its baseline. typos and shellcheck judge only the files a pull request changed. Workflow: `.github/workflows/code-quality.yml`.
- **proptest** (MB-172): property tests for the GST split (halves add up, half a paisa rounds away from zero, a return splits as the sale negated), the payer split (patient plus insurer is the bill) and NEWS2 (one band per reading, the band never falls as the score rises).
- **cargo-mutants** (MB-173): nightly only (`.github/workflows/mutants.yml`), on dose/CDS, payer split, GST split, NEWS2 and authorization decisions, time-capped, report uploaded, never blocking.

Every binary is pinned by version and sha256; knip and proptest went through the new-dependency review and the 7-day cooldown.

## Why

Each tool catches a class of defect the existing gates do not: dependencies nobody uses (build time and attack surface), broken workflow syntax, unquoted shell in boot scripts, misspelt identifiers and copy, dead web exports, money arithmetic that is right for the examples but not for every amount, and tests that pass whatever the code does. Fixing every existing finding first would touch hundreds of files nobody asked to change and hold the tools back for weeks; a baseline that only falls gets the protection today and the clean-up one file at a time. Counts per file and rule, not line numbers, so moving code does not trip it. One pull request because the owner asked for it and waived the size limit for it.

## Rejected

Turning each tool on blocking with no baseline: red on every open pull request. Report-only jobs: a warning nobody is made to read never falls. `cargo install` for the tools: slower, and the binaries with a sha256 are what the other jobs already use. A baseline keyed on line numbers: any edit above a finding would fail it. SwiftLint and detekt (MB-178): there is no native lint job to wire them into (the iOS and Android builds run only in the release and coverage workflows), and detekt as a Gradle plugin needs the Gradle dependency-verification lockfiles updated; left for a native CI job. cargo-semver-checks (MB-174): no crate is published, so there is no released API to compare against. `medbrains_core::money` as the proptest target: it lands with #6262; the tests use the rounding code that ships today.
