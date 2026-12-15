---
date: 2026-12-15
title: Model OPD autonomy switchboard, triage acuity, and auto-finish as deterministic core state machines
status: decided
area: clinical-workflow
---

## What

Added `medbrains_core::agentic` with:
1. A per-module `AutonomyPolicy` switchboard (`Off`, `DraftAndConfirm`, `HandsFree`) defaulting every module to fail-safe `Off`.
2. Five immovable `StatutoryHardLock` checkpoints (`ControlledSubstanceDispense`, `StatutoryDiagnosticForm`, `BloodCrossmatch`, `CriticalLabValue`, `ClinicalSignOff`) that always reject `HandsFree`.
3. Deterministic `classify_triage` acuity rules (`RedImmediate`, `YellowUrgent`, `GreenRoutine`) with explicit vitals thresholds.
4. Deterministic `evaluate_opd_lifecycle` transition rules where critical lab alerts and clinician sign-off take strict precedence over order holds, zero-fee report review queuing, and auto-close.

## Why

Hospital triage escalation, statutory clinical sign-offs, and encounter closure directly affect patient safety and regulatory compliance. Keeping these rules as pure, `const`-evaluable Rust state machines inside `medbrains-core` guarantees identical, auditable, zero-latency behaviour across backend services and offline clients, with fail-safe `Off` defaults aligned to `OS-PRINCIPLES.md`.

## Rejected

- Delegating triage acuity or encounter auto-finish decisions to LLM prompts: probabilistic outputs cannot guarantee statutory locks, hard critical-lab overrides, or reproducible threshold boundaries.
- Defaulting modules to `DraftAndConfirm` or `HandsFree`: violates fail-safe defaults and risks unintended automated transitions before a hospital opts in per module.
