---
date: 2026-12-18
title: Persist agentic run telemetry inside the kernel hash-chained audit log
status: decided
area: agentic
---

## What

Persist every agentic clinical evaluation (`opd.triage.classify`, `opd.lifecycle.evaluate`, and future Pharmacy/Lab/IPD agent runs) into the tenant's existing hash-chained `audit_log` via `medbrains_kernel::audit` under `entity_type = "agentic_run"`, and read bounded tenant telemetry via `medbrains_kernel::audit::list_by_entity_type` (`GET /api/opd/agentic/observability`).

## Why

1. Gives every hospital AgentCore-grade session/latency/token/HITL/statutory-block observability that is automatically SHA-256 hash-chained and verified by the nightly audit chain verifier (NABH, ICMR 2023, DPDP Act 2023).
2. Preserves strict kernel modularity (`check_kernel_no_domain.py`): `medbrains-kernel` only exposes a domain-free bounded `list_by_entity_type` reader, while clinical telemetry aggregation stays pure in `medbrains_core::agentic_telemetry`.
3. Works identically offline on MedBrains Box and in cloud deployments with zero schema migration risk.

## Rejected

- **Separate unchained `agentic_runs` table or third-party cloud-only telemetry (CloudWatch/Bedrock):** Loses tamper-evident hash chaining, breaks offline MedBrains Box deployments, and adds vendor lock-in.
