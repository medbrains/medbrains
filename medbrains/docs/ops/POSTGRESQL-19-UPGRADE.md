# PostgreSQL 17 → 19 Upgrade Playbook

Decision record: `medbrains/docs/decisions/2026-12-09-postgresql-19-upgrade-path.md`.
Target: PostgreSQL 19 (released 2026-11-19), via PG 18 compatibility checks where managed services or OS packages lag PG 19 GA.

## 1. Repository File Inventory (PG 17 Touchpoints)

Audited against the repository tree. Every file below pins PostgreSQL 17 (or an older floor) and must be updated in lockstep during Phase 1–2.

| Layer | Exact Paths | Current Pin / Role |
|---|---|---|
| CI & lint | `.circleci/config.yml`, `.github/workflows/ci.yml`, `.github/workflows/e2e.yml`, `.github/workflows/sonarqube.yml`, `medbrains/scripts/ci_postgres.sh`, `medbrains/.squawk.toml` | `ci_postgres.sh` installs `postgresql-17` via PGDG; `.squawk.toml` sets `pg_version = "17"` |
| Local dev & test scripts | `medbrains/Makefile`, `medbrains/scripts/test_db.sh`, `medbrains/scripts/adopt_baseline.sh`, `medbrains/scripts/dev/native_stack.sh`, `medbrains/scripts/dev/two_hospitals.sh`, `medbrains/scripts/staging_update_e2e.sh` | Homebrew `postgresql@17`, `PG_VERSION != 17` guard in `test_db.sh`, `postgres:17-alpine` in `staging_update_e2e.sh` |
| Docker & Compose | `medbrains/docker-compose.yml`, `medbrains/deploy/onprem/docker-compose.yml` | `postgres:17-alpine` and `/var/lib/postgresql/data` volume mount (note: PG 18+ official images mount `/var/lib/postgresql`). `medbrains/Dockerfile` and `medbrains/Dockerfile.release` are distroless Rust-only images with no Postgres packages |
| Standalone & cloud image | `medbrains/deploy/standalone/native-postgres.sh`, `medbrains/deploy/standalone/migrate-docker-postgres-to-native.sh`, `medbrains/deploy/standalone/medbrains-pg-backup`, `medbrains/deploy/standalone/medbrains-restore-drill`, `medbrains/deploy/cloud-image/bake.sh`, `medbrains/deploy/cloud-image/seal-check.sh` | `PG_MAJOR=17`, `PG_MIN_VERSION_NUM=170012` in `native-postgres.sh`; `etc/postgresql/17/main` & `var/lib/postgresql/17/main` in `seal-check.sh` |
| Terraform (AWS / on-prem) | `medbrains/infra/terraform/modules/standalone-vm/{aws-eks,aws-fargate,aws-k3s}/main.tf`, `medbrains/infra/terraform/modules/aurora/main.tf`, `medbrains/infra/terraform/modules-onprem/patroni-onprem/main.tf`, `medbrains/infra/terraform/envs/standalone/hospital-a/variables.tf` | RDS parameter group `family = "postgres17"`; legacy Aurora (`aurora-postgresql16`) and Patroni (`PostgreSQL 16`) modules also need alignment |
| MedBrains OS appliance | `medbrains/os/mkosi.conf`, `medbrains/os/mkosi.extra/usr/lib/medbrains/firstboot`, `medbrains/os/mkosi.extra/etc/apparmor.d/medbrains-postgres`, `medbrains/os/mkosi.extra/usr/lib/systemd/system/medbrains-{db-init,firstboot,server}.service`, `medbrains/os/mkosi.extra/usr/lib/systemd/system/postgresql@.service.d/10-medbrains.conf`, `medbrains/os/mkosi.extra/etc/sysctl.d/90-medbrains.conf`, `medbrains/crates/medbrains-os-update/src/boot.rs`, `medbrains/crates/medbrains-os-test/{budgets.json,src/main.rs}` | Debian trixie `postgresql-17`, `PG_VERSION=17`, AppArmor `/usr/lib/postgresql/17/bin/postgres`, `postgresql@17-main.service` in unit files, updater boot check, and VM tests |
| Rust DB & server | `medbrains/Cargo.toml`, `medbrains/crates/medbrains-db/src/pool.rs`, `medbrains/crates/medbrains-db/oracle/0001_baseline.sql`, `medbrains/crates/medbrains-db-migrations/src/testing.rs`, `medbrains/crates/medbrains-db-topology/src/cache.rs`, `medbrains/crates/medbrains-server/src/{preflight.rs,main.rs}` | `MIN_PG_VERSION = 160_000` in `preflight.rs`; vendored `sqlx 0.8.6`; `uuid` lacks `"v7"`; `0001_baseline.sql` documents PG 18+ `pg_dump` `\restrict` stripping |
| Docs & specs | `ENGINEERING.md`, `medbrains/docs/{DEV-SETUP.md,TESTING-DB.md,ops/BACKUP-RESTORE.md}`, `medbrains/deploy/standalone/README.md`, `medbrains/os/README.md`, `medbrains/apps/docs/docs/{admin/backups.md,developer/index.md}`, `medbrains/RFCs/COMPLIANCE-GAP-2026-10.md` | Version references and local setup instructions |

## 2. Pre-Flight Gates (Run Before Any Cutover)

1. **SCRAM-SHA-256 audit (MD5 deprecation gate):** run on every target cluster and refuse cutover if any row returns:
   ```sql
   SELECT rolname, left(rolpassword, 14) AS auth_scheme
   FROM pg_authid
   WHERE rolcanlogin AND rolpassword IS NOT NULL
     AND rolpassword NOT LIKE 'SCRAM-SHA-256$%';
   ```
   Reset any flagged role under `SET password_encryption = 'scram-sha-256'` before upgrading.
2. **Data checksum parity:** verify `SHOW data_checksums;` returns `on`. PG 18+ enables checksums by default on `initdb`; if an attach-mode PG 17 cluster has checksums off, run `pg_checksums --enable` offline or pass `--no-data-checksums` to the PG 19 `initdb` before `pg_upgrade`.
3. **Backup & restore proof:** run `medbrains-pg-backup` and prove recovery via `medbrains-restore-test` (`medbrains/docs/ops/BACKUP-RESTORE.md`). Keep the pre-upgrade encrypted dump and filesystem/EBS snapshot until post-upgrade soak passes.
4. **Baseline telemetry:** export top-50 statements from `pg_stat_statements` (mean/p95 time, shared blocks read/hit, plan calls) and record `pg_stat_user_tables` dead tuples/size.
5. **Client tool alignment:** upgrade `pg_dump` / `pg_restore` to PG 19 first (`EnvironmentFile=-/etc/medbrains/postgres.env`). Note that PG 18+ `pg_dump` emits `\restrict` meta-commands; keep stripping psql meta-commands when regenerating `medbrains/crates/medbrains-db/oracle/0001_baseline.sql`.

## 3. Hospital Appliance & Standalone VM Upgrade (`pg_upgrade`)

Applies to native systemd hosts (`deploy/standalone/native-postgres.sh`) and MedBrains OS main machines (`medbrains/os/`).

### MedBrains OS packaging note

Debian trixie ships PostgreSQL 17 natively. Until the appliance base moves to a Debian release carrying PG 19, `medbrains/os/mkosi.conf` must pull `postgresql-19` and `postgresql-client-19` from the signed PGDG repository (matching `PGDG_FPR` in `native-postgres.sh`). Update all coupled OS files in the same release image:
- `firstboot`: `PG_VERSION=19` and tune `io_method = worker`, `io_min_workers = 2`, `io_max_workers = 4` (or `8` on >8 GB RAM); `jit = off` is now PG 19's default.
- `apparmor.d/medbrains-postgres`: update `/usr/lib/postgresql/17/` paths to `/usr/lib/postgresql/19/`.
- Keep `io_method = worker` initially. Only switch to `io_method = io_uring` after adding `SupplementaryGroups=medbrains-uring` (gid `977`, `sysctl.d/90-medbrains.conf`) to `postgresql@.service.d/10-medbrains.conf` and passing `medbrains-os-test`.
- Systemd units (`medbrains-{db-init,firstboot,server}.service`) and `medbrains-os-update/src/boot.rs`: switch `postgresql@17-main.service` to `postgresql@19-main.service` (or dual-accept during the one-hop A/B upgrade window so rollback to slot A still passes health checks).

### Standalone VM `pg_upgrade` sequence

1. **Install PG 19 beside PG 17:** set `PG_MAJOR=19` and `PG_MIN_VERSION_NUM=190000` (or latest security minor) and install `postgresql-19` + `postgresql-client-19` with `create_main_cluster = false`.
2. **Initialize empty PG 19 cluster** on a staging port (`5433`) with matching locale (`en_US.UTF-8`), UTF-8 encoding, `--data-checksums`, and `scram-sha-256` `pg_hba.conf`.
3. **Dry-run check (while PG 17 serves):**
   ```bash
   runuser -u postgres -- /usr/lib/postgresql/19/bin/pg_upgrade \
     --check --link \
     -b /usr/lib/postgresql/17/bin -B /usr/lib/postgresql/19/bin \
     -d /var/lib/postgresql/17/main -D /var/lib/postgresql/19/main \
     -o "-c config_file=/etc/postgresql/17/main/postgresql.conf" \
     -O "-c config_file=/etc/postgresql/19/main/postgresql.conf"
   ```
4. **Maintenance window cutover (typically <2 min with `--link`):**
   - Stop `medbrains-server` and `postgresql@17-main`. Take LVM/EBS snapshot before `--link`.
   - Re-run `pg_upgrade --link` without `--check` (PG 18+ preserves optimizer statistics automatically, cutting post-upgrade cold-plan stalls).
   - Switch PG 19 to port `5432`, update `/etc/medbrains/postgres.env` `PATH` to `/usr/lib/postgresql/19/bin`, update `/etc/medbrains/postgres-cluster`, and start `postgresql@19-main`.
   - Run `medbrains-server preflight`, start `medbrains-server`, then run `vacuumdb --all --analyze-only --missing-stats-only`.
5. **Docker Compose (dev/on-prem):** bump `postgres:17-alpine` → `postgres:19-alpine` and change the volume mount target from `/var/lib/postgresql/data` to `/var/lib/postgresql` per official PG 18+ container conventions (dump/restore existing dev volumes).

## 4. Cloud & HA Upgrade (Logical Replication / Managed Engine)

Applies to AWS RDS/Aurora (`medbrains/infra/terraform/modules/...`) and multi-node Patroni clusters (`modules-onprem/patroni-onprem`).

1. **Managed RDS/Aurora:** verify AWS engine support for PG 19 (or stage on PG 18 first if RDS PG 19 is not yet available in `ap-south-1`). Create a new parameter group (`family = "postgres19"`), enable `pg_stat_statements`, and test Blue/Green Deployment in staging before production switchover.
2. **Zero-downtime logical replication (Patroni / self-managed cloud):**
   - Ensure `wal_level = logical` on PG 17 primary and every table has a primary key or `REPLICA IDENTITY`.
   - Provision PG 19 target, restore schema (`pg_dump --schema-only`, stripping `\restrict` if piped outside `psql`), and create `PUBLICATION` / `SUBSCRIPTION`.
   - Monitor replication lag to zero, briefly pause writes (`medbrains-server` maintenance mode), sync sequences (`sequences` table is regular rows, so it replicates; verify any Postgres `SEQUENCE` objects too), cut `DATABASE_URL` + `REPORTS_DATABASE_URL` to PG 19, and resume traffic.
   - Keep PG 17 in reverse logical sync or read-only warm standby during the 24-hour soak window.

## 5. Rust, SQLx & UUIDv7 Checklist

- **`uuid` crate (`medbrains/Cargo.toml`):** add `"v7"` to `uuid = { version = "1", features = ["v4", "v5", "v7", "serde"] }`. Keep `sqlx::types::Uuid` unchanged on the wire; switch high-write table ID generators (`audit_log`, outbox, orders) incrementally to `uuid::Uuid::now_v7()` and SQL defaults to `uuidv7()` only in Phase 3 (after PG 18+/19 is universal).
- **`sqlx` upgrade (`medbrains/Cargo.toml`, `medbrains/vendor/`):** validate vendored `sqlx 0.8.6` against PG 19 wire protocol and `SCRAM-SHA-256` in CI (`make test-db`). Track moving to `sqlx 0.9` so the double-close workaround in `medbrains/crates/medbrains-db/src/pool.rs` (`close_fully`) can be retired.
- **Offline query cache (`.sqlx/`):** run `make prepare-sqlx` against a local PG 19 cluster and inspect diffs for type/nullability shifts (e.g., `INSERT ... ON CONFLICT DO SELECT` return types). Never hand-edit `.sqlx/`.
- **Startup preflight (`medbrains/crates/medbrains-server/src/preflight.rs`):** raise `MIN_PG_VERSION` from `160_000` to `170_000` immediately (migrations already require `transaction_timeout`), then to `190_000` once all active fleets finish Phase 2.
- **Standby `WAIT` & read replicas:** introduce `create_read_replica_pool` in `medbrains/crates/medbrains-db/src/pool.rs` (backing `reports_pool` in `medbrains-server/src/main.rs` and `TopologyRouter::reader_pool` in `medbrains-db-topology/src/cache.rs`). Propagate the writer's `pg_current_wal_lsn()` on write-then-read flows and issue PG 19 standby `WAIT FOR LSN '<lsn>' WITH (timeout => '2s')` before reading, falling back to primary on timeout.
- **Migration linter (`medbrains/.squawk.toml`):** bump `pg_version = "19"` in Phase 1 so new migrations are checked against PG 19 lock behavior.

## 6. Observability & Plan Stability

- **`pg_stat_statements`:** load via `shared_preload_libraries = 'pg_stat_statements'` in `conf.d/10-medbrains.conf` (and RDS parameter groups). Compare post-upgrade top-50 queries against Phase 0 baselines for mean latency, buffer reads, and row estimates; keep `log_parameter_max_length = 0` so no PHI enters logs.
- **Plan regression shield (`pg_plan_advice` / `pg_stash_advice`):** capture plan advice for critical OPD queue, billing ledger, and pharmacy FEFO queries before cutover. If a PG 19 planner change causes a p95 regression >25%, stash the verified plan advice immediately while a permanent index/query fix goes through PR review.
- **Maintenance metrics:** track `pg_stat_progress_vacuum` (confirming parallel index vacuum activity) and schedule `REPACK (CONCURRENTLY)` on high-churn clinical tables during off-peak hours instead of `VACUUM FULL`.

## 7. Verification & Rollback Gates

### Go / No-Go Verification (all must pass)

- `medbrains-server preflight` exits `0` (`db.version` ≥ 190000, migrations applied, `medbrains_app` non-superuser RLS enforced).
- `GET /api/health` returns HTTP 200 with `"status":"ok"` (matching `medbrains/docs/ops/MONITORING.md`).
- Full Rust DB & RLS suites pass on PG 19 (`cargo test --locked -p medbrains-db -p medbrains-db-migrations`, including `tenant_walls` and `audit_chain_links`).
- Nightly `medbrains-pg-backup` and `medbrains-restore-test` succeed using PG 19 client tools.
- On MedBrains OS: `medbrains-os-test` passes AppArmor confinement, systemd sandboxing, and idle memory budget (<250 MB Postgres cgroup on 4 GB appliance).

### Rollback Triggers & Procedure

Trigger rollback if p95 query latency rises >50% after plan advice, RLS/authz tests fail, WAL archiving stalls, or backup/restore fails.
- **Standalone / Appliance (`pg_upgrade --link`):** stop `medbrains-server` and `postgresql@19-main`; restore the pre-cutover LVM/EBS snapshot (because `--link` shares relfilenodes and modifies them once PG 19 writes); restore `/etc/medbrains/postgres.env` to `/usr/lib/postgresql/17/bin`; start `postgresql@17-main` (or boot slot A on MedBrains OS). Do **not** drop the PG 17 data directory until 7 days after cutover.
- **Cloud / Blue-Green / Logical Replication:** repoint `DATABASE_URL` to the warm PG 17 primary (or reverse-replicated standby), verify zero lost committed transactions via `audit_log` hash chain, and retain PG 19 diagnostics (`pg_stat_statements`, logs) for root-cause analysis.
