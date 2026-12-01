---
date: 2026-12-01
title: CI builds the Rust test binaries once and runs them in four shards
status: decided
area: engineering
---
## What

The Rust tests job in `.github/workflows/ci.yml` is split in three. Refs #6289.

1. **`Rust tests: build`** (`rust-test-build`): the same toolchain and dependency cache as before (the `cargo-test-` key, which `e2e.yml` restores), skipped on release and hotfix runs by `no-cache` as before. It runs `cargo nextest archive --workspace --exclude medbrains-desktop --profile ci` and uploads `nextest-archive.tar.zst` as an artifact kept one day. Doc tests (`cargo test --doc`) stay here, because they compile as they run.
2. **`Rust tests: shard N/4`** (`rust-test`, a matrix of four): checks out the source (tests read fixtures and migrations beside their crate), sets up PostgreSQL 17 with `scripts/ci_postgres.sh` as before, installs the same pinned nextest, downloads the archive and runs `cargo-nextest nextest run --archive-file … --workspace-remap . --partition hash:N/4 --profile ci`. No compile. It calls `cargo-nextest` directly, so rustup never installs the pinned toolchain on a runner that compiles nothing; the archive carries the standard library the binaries need.
3. **`Rust tests`** (`rust-tests`): the name branch protection requires. It runs whenever Rust changed (`always()`), fails unless the matrix result is `success` (a failed or skipped build or shard fails it), merges the four JUnit files into one `junit.xml`, publishes the per-test summary and uploads it as `rust-junit`, the artifact `e2e.yml`'s report reads. When no Rust changed it is skipped, which counts as passing, as before.

The nextest install (version and sha256) moved to `scripts/ci_install_nextest.sh`, so the build and the shards cannot drift apart.

Measured locally on 2026-12-01 (macOS arm64, nextest 0.9.152, the `ci` profile):

- The full workspace archive: 249 test binaries plus 10 non-test binaries and the standard library, 3,784 tests (3,575 run, the rest `#[ignore]`), **957 MB** compressed, 4.5 GB unpacked. The Linux archive should be of the same order: the dev profile keeps debug info out of the binaries on both (`line-tables-only`, `split-debuginfo = "unpacked"`, none for dependencies).
- `hash:N/4` splits those 3,575 tests 923 / 850 / 889 / 913, with the server integration binary 276 / 249 / 241 / 273.
- A three-crate archive (medbrains-core, medbrains-db-migrations, medbrains-ot, whose clash tests create databases through `MEDBRAINS_TEST_PG`) ran as `hash:1/2` and `hash:2/2` against a throwaway PostgreSQL 17, with no Rust toolchain on `PATH`: 161 + 129 tests, all passed, none in both halves; the merge step above combined the two JUnit files into one with 290 test cases.
- nextest writes `junit.xml` under the workspace's `target/nextest/ci/`, the path the old job used, not under the extracted archive.

### Failures the first sharded run found, and their fixes

Two tests failed in the shards that passed when one machine ran everything. Both depended on what another test had happened to do first; sharding changed what ran first. Each was reproduced on a fresh PostgreSQL 17 set up like `scripts/ci_postgres.sh`, failing before the fix and passing after.

- **`medbrains-dashboard::launcher_favourites_db`** failed with "query would be affected by row-level security policy for table user_favourite_screens". Cause: migration 0001 is a `pg_dump` and runs `SET row_security = off`, which lasts for the session, and `medbrains_db_migrations::run` migrated on a connection it then handed back to the caller's pool. A later transaction as `medbrains_app` that drew that connection failed every query row level security applies to. Only the test that migrates a fresh database meets it; on one machine another binary always migrated `medbrains` first. Fix: `run` migrates on a connection detached from the pool and closes it after. This also covers the server, which migrates on its request pool when `MIGRATION_DATABASE_URL` is unset. Rejected: `RESET row_security` after migrating (resets one setting and leaves the dump's others, such as `check_function_bodies = off`); editing migration 0001 (applied migrations are checksummed).
- **`medbrains-server::integration pharmacy_delivery_choice_test::a_pay_first_patient_gets_a_link_and_it_goes_once_paid`** found online payment off. Cause: the tests in one nextest slot share one hospital, and `online_providers_test` ends with PayU as the active provider; payment links are wired for Razorpay only, so a pay-first patient was refused. Fix: `delivery_choice_world::setup` sets `payments.active_provider` to Razorpay itself, as `payments_world` already does. Rejected: making `online_providers_test` restore the setting (any other test that changes it would break this one again; a test states what it needs).

## Why

Owner: "reuse the already built binary". On main the job took about 40 minutes: 15 minutes compiling, then 22.5 minutes running 3,574 tests from 248 binaries on one 4-core runner. Running is the larger half and needs no compiler, so the compile happens once and four runners share the run. Expected: about 15 minutes of build, a minute or two to download and unpack the archive, then about 6 minutes per shard (22.5 / 4, plus PostgreSQL setup that already ran before), so roughly 25 minutes end to end instead of 40. The integration binary's tests are spread by hash like the rest, so each shard runs its share with its own databases per slot (`crates/medbrains-server/tests/common.rs`).

## Rejected

- **Only the tests a change affects** (by crate graph or test impact): worth more than sharding on a small PR, but needs a trustworthy dependency map and a rule for when to run everything. Deferred to a follow-up; sharding helps every run now.
- **sccache**: a second cache beside `actions/cache`, with its own storage and keys, for a build that is already warm from the cache most of the time. Rejected for now.
- **More shards than four**: each shard pays for a runner, checkout, PostgreSQL install and archive download; four already brings the run below the build. Revisit with real timings.
- **A faster linker (mold)**: linking 248 test binaries is a large part of the build. The next step, in its own PR, because it changes the build rather than the layout of the job.
- **Uploading `target/` instead of an archive**: many gigabytes of intermediate files; the archive holds only the binaries, build-script outputs and the standard library that running needs.
