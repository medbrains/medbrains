---
date: 2026-12-15
title: Drop 52 verified-dead unused tables in migration 1548
status: decided
area: database
---

## What

Drop 52 unused tables (32 from `0330_print_data.sql` and 20 other dead schema tables) in migration `1548_drop_dead_unused_tables.sql` (`#5970`).

## Why

- None of the 52 tables are referenced anywhere in `crates/`, `apps/`, `packages/`, or `scripts/`.
- None have incoming foreign keys from live tables, nor any view or PL/pgSQL function references.
- Keeping dead tables inflates RLS policy, backup, audit, and schema maintenance overhead; dropping them also eliminates 17 of the 19 `double precision` money columns tracked in `#5969`.
- Live sibling tables (`patient_insurances`, `ipd_discharge_tat_log`, `ipd_intake_output`, `intake_output`) and CMS/audit tables are left untouched.

## Rejected

- **Keeping dead tables as empty stubs:** rejected because unused tables still carry RLS, backup, and schema audit cost without serving any runtime path.
- **Dropping CMS or dual-named sibling tables in the same pass:** deferred until duplicate-table data migration is verified separately.
