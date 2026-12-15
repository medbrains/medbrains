---
date: 2026-12-15
title: Unify Rust Relation enum with SpiceDB schema.zed and remove lossy mapping
status: decided
area: authz
---

## What

1. Added the 10 `infra/spicedb/schema.zed` subject relations (`attending`, `creator`, `dept_member`, `doctor`, `group_member`, `ordering_provider`, `patient_attending`, `prescriber`, `runner`, `ward_member`) to `medbrains_authz::Relation` with matching `implies()` edges so the Postgres fallback evaluates them identically to SpiceDB.
2. Declared the 10 Rust sharing relations (`consultant`, `attending_physician`, `phlebotomist`, `nurse`, `referred_to`, `followup_assignee`, `approver`, `auditor`, `billing_viewer`, `billing_editor`) directly in `infra/spicedb/schema.zed` and changed `relation_to_relname` in `medbrains-authz-spicedb` to return `rel.as_code()` losslessly.
3. Switched `SpiceDbBackend::read_consistency()` from `MinimizeLatency` to `FullyConsistent` so revocations are never served stale across the quantization window.
4. Added `check-relation-parity` to `Makefile`'s `check-all` target so future drift fails CI immediately.

## Why

Before this change (#6043 items 1–3), 10 SpiceDB relations were invisible to the Postgres fallback during SpiceDB outages or pending revocations, 9 Rust relations were lossily collapsed into plain `viewer`/`editor` in SpiceDB (so revoking one could delete another grant), and `read_consistency()` used `MinimizeLatency` which could serve recently revoked tuples as active.

## Rejected

- Keeping the lossy mapping to `viewer`/`editor` in `backend_spicedb.rs`: revoking `Relation::Nurse` deletes a `Relation::Viewer` tuple for the same subject and causes SpiceDB and Postgres to disagree.
- Ignoring `check-relation-parity` from `check-all`: allows new relations to drift silently between the two engines.
