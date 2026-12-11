---
date: 2026-12-11
title: Settings, workflows, and legacy hospital records follow a 6-rule backward-compatibility contract
status: decided
area: architecture
---

## What

Every MedBrains module — starting from Patient Registration through OPD, Lab, Radiology, Pharmacy, IPD, Billing, Consent, and offline mobile sync — follows six backward-compatibility rules whenever a hospital changes a setting, tariff, master table, or workflow (tracked under Jira `MB-288`, `MB-289`, `MB-290`, `MB-291`):

1. **Create-strict, edit-forgiving validation (Registration & Masters):** New mandatory fields or stricter formats apply to newly created records. Editing a legacy record validates the fields being changed plus hard clinical safety invariants, without blocking staff over newly introduced fields (surface missing new fields as soft recommendations). Legacy UHID formats remain searchable forever.
2. **Snapshot at irreversible state transitions:** Freeze active rules and values onto records at sign-off or finalization — OPD number, consent version/text hash, verified lab reference range/unit/flag, dispensed drug/batch/GST%, finalized invoice tariff/tax, and signed clinical note template/code system (ICD-10/ICD-11). Never recompute closed records from live `tenant_settings`.
3. **Effective-dated masters and soft retirement:** Tariffs, tax slabs, packages, and ranges use `effective_from`/`effective_to`. Discontinued drugs, tests, and disabled module bricks are soft-retired so historical records stay readable, auditable, and returnable.
4. **In-flight workflow version pinning:** Long-lived workflows (IPD stays, multi-step lab orders, PM-JAY/TPA claims, approval chains) pin the policy/workflow version active when started so mid-day setting changes never strand open patients.
5. **Additive-only settings and sync schemas:** Every `tenant_settings` JSONB update preserves sibling keys at every nesting level — PostgreSQL `existing || patch` merges top-level keys only, so nested objects must use recursive JSONB merge or targeted `jsonb_set` updates. Each blob carries `schema_version` with deterministic forward upcasters (`MB-290`), safe defaults for missing keys, and N-2 server compatibility for offline mobile sync payloads.
6. **Immutable settings audit trail and legacy-fixture tests:** Record every settings/policy change (`actor`, `category`, `key`, `old_value`, `new_value`, `effective_from`, `reason`; `MB-291`), and test releases against legacy fixtures (minimal 2025 patient registration, pre-ABHA visit, prior-tariff invoice; `MB-289`).

Security, permission, and regulatory safety fixes remain **fail-closed** — unsafe legacy behaviour is never silently preserved, and breaking safety upgrades ship with an explicit migration and changelog notice.

## Why

Hospitals operate MedBrains for years while updating UHID/OPD numbering, intake requirements, ICD coding, lab reference ranges, pharmacy formularies, GST rates, and insurance checklists. Without a single contract, one admin setting change can block clerks from editing existing patients' phone numbers, strand in-flight IPD/lab orders, silently re-enable disabled features (as seen in `2026-12-01-ai-settings-safe-defaults.md`), or alter historical clinical and financial records in violation of NABH/JCI immutability and GST audit rules.

## Rejected

- **Full-object PUT overwrites and strict validation on legacy edits:** Blocks hospital desks from updating returning patients and silently drops sibling keys in `tenant_settings`.
- **Re-evaluating closed clinical or billing records from live settings:** Violates NABH/JCI medical-record immutability and breaks GST/payer invoice reprints.
- **Keeping unsafe legacy code paths alive forever:** Creates security bypasses and permanent UI debt; data remains backward compatible while deprecated UI retires once in-flight workflows drain.
