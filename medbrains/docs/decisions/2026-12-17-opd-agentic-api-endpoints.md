---
date: 2026-12-17
title: Expose OPD agentic policy, triage classification, and lifecycle evaluation via kernel-audited HTTP routes
status: decided
area: clinical-workflow
---

## What

Added four RBAC-guarded endpoints in `medbrains-opd::agentic_api`:
- `GET /api/opd/agentic/policy` (`opd.queue.view`) and `PUT /api/opd/agentic/policy` (`admin.settings.general.manage`), storing `AutonomyPolicy` under `tenant_settings` (`opd/agentic_policy`) through `medbrains_kernel::config::upsert_setting_audited`.
- `POST /api/opd/agentic/triage/classify` (`opd.vitals.create`) delegating to `medbrains_core::agentic::classify_triage`.
- `POST /api/opd/agentic/lifecycle/evaluate` (`opd.queue.view`) reading the hospital's authoritative `opd_lifecycle` policy server-side before invoking `medbrains_core::agentic::evaluate_opd_lifecycle`.

## Why

Centralizing policy storage through `medbrains_kernel::config` gives advisory-locked JSONB writes, audit trail rows, and fail-safe `Off` defaults without new database migrations. Reading `opd_lifecycle` server-side on evaluation prevents clients from spoofing `HandsFree` mode when a hospital has kept automation `Off` or `DraftAndConfirm`.

## Rejected

- Accepting `policy_mode` from the client on `/api/opd/agentic/lifecycle/evaluate`: would allow an untrusted client to bypass hospital autonomy controls.
- Writing raw `sqlx::query!` directly to `tenant_settings` inside `medbrains-opd`: violates the kernel config boundary and skips advisory-locked audit logging.
