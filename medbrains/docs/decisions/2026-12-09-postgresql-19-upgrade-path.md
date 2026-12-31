---
date: 2026-12-09
title: Phased PostgreSQL 17 to 19 upgrade path
status: proposed
area: database
---

## What

Upgrade MedBrains from PostgreSQL 17 to PostgreSQL 19 (released 2026-11-19) in four gated phases, using PostgreSQL 18 as an intermediate validation step where managed clouds or Debian packages lag PG 19 GA:

1. **Phase 0 — Compatibility prep (on PG 17):** verify zero `md5` passwords in `pg_authid`, confirm `--data-checksums` on every cluster, enable `uuid` feature `"v7"` in `medbrains/Cargo.toml` alongside existing `uuid::Uuid` / `sqlx::types::Uuid` bindings, and capture `pg_stat_statements` latency baselines.
2. **Phase 1 — CI, dev, and staging on PG 19 (with PG 18 compatibility matrix where RDS/Aurora lags):** bump `medbrains/scripts/ci_postgres.sh`, local scripts, `medbrains/.squawk.toml`, and `make prepare-sqlx` metadata; keep `MIN_PG_VERSION` in `medbrains/crates/medbrains-server/src/preflight.rs` at `170_000` during the dual-version window before raising to `190_000`.
3. **Phase 2 — Fleet upgrade (standalone VMs, cloud RDS/Aurora/Patroni, MedBrains OS appliances):** run `pg_upgrade` for standalone/appliance hosts with pre-upgrade snapshots and logical replication for zero-downtime cloud or multi-hospital clusters.
4. **Phase 3 — Feature adoption (only after 100% of a deployment tier runs PG 19):** adopt auto-scaling AIO workers, standby `WAIT` read-your-writes, `REPACK (CONCURRENTLY)`, `INSERT ... ON CONFLICT DO SELECT`, parallel index autovacuum, and `pg_plan_advice` / `pg_stash_advice`.

The full file inventory, runbook, Rust checklist, and rollback gates live in `medbrains/docs/ops/POSTGRESQL-19-UPGRADE.md`.

## Why

PostgreSQL 19 builds directly on PostgreSQL 18's storage and indexing overhaul and removes operational workarounds MedBrains carries today:

### PostgreSQL 18 foundation (inherited by PG 19)

- **Native Asynchronous I/O (`io_method`):** replaces synchronous OS read-ahead with `worker` or `io_uring` async reads, cutting latency on sequential scans, bitmap heap scans, and `VACUUM`. On MedBrains OS, `medbrains/os/mkosi.extra/etc/sysctl.d/90-medbrains.conf` already gates `io_uring` via `kernel.io_uring_disabled = 1` and `kernel.io_uring_group = 977` (`medbrains-uring` in `sysusers.d/medbrains.conf`), so `io_method = worker` works immediately under existing hardening while `io_uring` can be opted in after security sign-off.
- **Native `uuidv7()`:** time-ordered UUIDs cut B-tree leaf page splits and WAL volume on high-churn clinical tables (`audit_log`, prescriptions, lab orders, outbox events). Paired with Rust `uuid::Uuid::now_v7()` and `sqlx::types::Uuid`, both SQL defaults and Rust-generated IDs keep monotonic locality without schema type changes.
- **B-tree Skip Scan:** lets existing `(tenant_id, ...)` composite indexes serve queries that omit a low-cardinality leading or intermediate column, reducing duplicate secondary indexes across RLS-scoped tables.
- **Virtual Generated Columns:** computes derived fields on read by default without extra heap storage or table rewrites.
- **Native OAuth 2.0 authentication (`oauth` in `pg_hba.conf`):** enables short-lived token authentication backed by Kanidm on MedBrains OS appliances and SSO IdPs on cloud hosts, replacing static admin passwords over time.
- **Data checksums by default:** matches MedBrains' existing `--data-checksums` requirement in `firstboot` and `native-postgres.sh`, eliminating checksum mismatch traps on new clusters.

### PostgreSQL 19 capabilities (released 2026-11-19)

- **Auto-scaling AIO workers (`io_min_workers` / `io_max_workers`):** scales worker pools automatically with load instead of holding fixed idle processes on 4 GB hospital appliances (`medbrains/os/mkosi.extra/usr/lib/medbrains/firstboot`).
- **Standby `WAIT` read-your-writes:** lets a read replica wait until a given WAL LSN is replayed before serving a query. Pairing this with a proposed `create_read_replica_pool` helper (alongside `reports_pool` in `medbrains/crates/medbrains-server/src/main.rs` and `TopologyRouter::reader_pool` in `medbrains/crates/medbrains-db-topology/src/cache.rs`) lets clinical dashboards offload reads safely without stale-chart races.
- **Native `REPACK (CONCURRENTLY)`:** reclaims table and index bloat online in core Postgres, avoiding third-party `pg_repack` packages and `ACCESS EXCLUSIVE` stalls on 24/7 wards.
- **`INSERT ... ON CONFLICT DO SELECT`:** returns existing rows on conflict in one statement without a no-op `DO UPDATE` that creates dead tuples and extra WAL.
- **Parallel Index Autovacuum:** vacuums multiple indexes in parallel on busy tables (e.g., billing, pharmacy stock, audit logs), preventing wraparound and bloat spikes.
- **`pg_plan_advice` and `pg_stash_advice`:** lets operators pin known-good query plans across the major upgrade without editing compiled SQLx queries or shipping emergency releases.
- **`jit = off` default:** aligns with MedBrains OS's `MemoryDenyWriteExecute=yes` systemd hardening (`postgresql@.service.d/10-medbrains.conf`), where `firstboot` already forces `jit = off`.
- **SCRAM-SHA-256 enforcement and MD5 deprecation:** PG 19 advances MD5 password removal; MedBrains already sets `password_encryption = 'scram-sha-256'` in `native-postgres.sh` and `firstboot`, so verification is limited to legacy/attach-mode clusters.

## Rejected

- **Staying on PostgreSQL 17 indefinitely:** leaves B-tree bloat from random UUIDv4 primary keys, manual bloat maintenance, single-threaded index autovacuum, and no native read-your-writes replica coordination.
- **Big-bang jump directly to PG 19-only SQL on day one:** breaks managed AWS RDS/Aurora environments and Debian trixie appliance builds that may trail PGDG PG 19 availability, and prevents safe rollback during fleet rollout.
- **Enabling `io_method = io_uring` unconditionally on MedBrains OS:** bypasses the kernel attack-surface gate in `sysctl.d/90-medbrains.conf` (`kernel.io_uring_disabled = 1`). Default to `io_method = worker` with PG 19 auto-scaling first, and enable `io_uring` only after kernel/AppArmor testing.
- **Replacing PostgreSQL with an external extension (`pg_repack`, custom UUID extensions) on PG 17:** adds native shared-library build/ABI risk to hospital appliances and RDS parameter groups for capabilities PG 18–19 now ship in core.
