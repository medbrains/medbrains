---
date: 2026-12-15
title: Model OPD autonomy switchboard, triage acuity, and auto-finish as deterministic core state machines
status: decided
area: clinical-workflow
---

## What

Added `medbrains_core::agentic` with traceable safety requirements:
- **REQ-AGT-001** (`policy_defaults_to_off_fail_safe`): per-module `AutonomyPolicy` defaults every module to fail-safe `Off`.
- **REQ-AGT-002** (`statutory_hard_locks_always_refuse_hands_free`): five immovable `StatutoryHardLock` checkpoints always reject `HandsFree`.
- **REQ-AGT-003** (`triage_validation_and_green_boundaries`): `classify_triage` rejects empty or physiologically out-of-range vitals instead of returning `GreenRoutine`.
- **REQ-AGT-004** (`triage_red_immediate_triggers_and_boundaries`, `triage_yellow_urgent_boundaries_and_red_precedence`): deterministic `RedImmediate` / `YellowUrgent` thresholds with red-over-yellow precedence.
- **REQ-AGT-005** (`opd_lifecycle_exhaustive_safety_invariants`, `opd_lifecycle_order_aware_transitions`): critical lab alerts and clinician sign-off strictly precede order holds, zero-fee report review, and auto-close.

**Failure Table (FMEA):**

| Failure mode | Clinical effect | Detection | Required response |
| --- | --- | --- | --- |
| No vitals or red flag supplied | False reassurance if treated as routine | `validate_triage_input` | Return `Err(TriageInputError::NoMeasurements)`; require nurse vitals entry |
| Out-of-range vital (e.g., SpO2 `255`) | Corrupted acuity classification | `validate_triage_input` bounds | Return `Err(TriageInputError::OutOfRange)`; prompt re-measurement |
| Request `HandsFree` on statutory lock | Regulatory violation (NDPS/PCPNDT/blood) | `try_unlock_statutory` | Return `Err(StatutoryLockError)` with statutory basis |
| Critical lab alert with `HandsFree` / orders | Missed urgent escalation | `evaluate_opd_lifecycle` top guard | Return `HardBlockedCriticalAlert` in every mode |
| Unsigned consult under `HandsFree` | Premature closure without clinician review | `evaluate_opd_lifecycle` second guard | Return `AwaitingClinicianSignOff`; never auto-close |

## Why

Hospital triage escalation, statutory clinical sign-offs, and encounter closure directly affect patient safety and regulatory compliance. Keeping these rules as pure, `const`-evaluable Rust state machines inside `medbrains-core` guarantees identical, auditable, zero-latency behaviour across backend services and offline clients, with fail-safe `Off` defaults aligned to `OS-PRINCIPLES.md`.

## Rejected

- Delegating triage acuity or encounter auto-finish decisions to LLM prompts: probabilistic outputs cannot guarantee statutory locks, hard critical-lab overrides, or reproducible threshold boundaries.
- Defaulting modules to `DraftAndConfirm` or `HandsFree`: violates fail-safe defaults and risks unintended automated transitions before a hospital opts in per module.
