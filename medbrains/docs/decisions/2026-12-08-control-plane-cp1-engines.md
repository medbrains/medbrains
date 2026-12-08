---
date: 2026-12-08
title: Control Plane CP-1b–1d SOP DAG, 4-axis pricing, hybrid PQ leases, and kernel API
status: decided
area: control-plane
---

## What

Extends `medbrains-control-plane` and ships the permission-gated Control Plane Console (CP-1b through CP-1d):

1. **Verifiable Go-Live SOP DAG (`medbrains-control-plane::sop`):** generates tailored hospital commissioning steps from a `SetupBlueprint`, validates acyclicity and prerequisites via Kahn's topological BFS, and enforces non-empty actor/evidence/waiver audit fields before any step transition.
2. **4-Axis Minor-Unit Pricing (`medbrains-control-plane::pricing`):** computes integer minor-currency quotes across `BasePlatform`, `BrickSubscription`, `CapacityTier` (progressive `TierBand`s), and `MeteredUsage` with multi-campus and annual discounts plus declarative jurisdiction-agnostic tax components. Statutory `ReadOnlyArchive` and `Disabled` bricks always bill `0`.
3. **Post-Quantum Hybrid `.mblease` v2 (`medbrains-control-plane::lease`):** signs and verifies offline hospital lease envelopes using an AND-policy across classical Ed25519 and FIPS 204 ML-DSA-65 (`medbrains_core::signature`, `aws-lc-rs`) with domain-separated canonical input (`medbrains-mblease-v2\0`), mandatory self-verification on sign, anti-rollback `lease_seq` / `revocation_epoch` watermarks, clock-rewind clamping (`now.max(max_observed_unix)`), and `ReadOnlyArchive` write refusal.
4. **Kernel-Compliant HTTP API & Web Studio (`medbrains-control-plane-api`, `/control-plane`):** defines four scoped base-plate permissions (`control_plane.{studio.view, intake.evaluate, pricing.quote, lease.verify}`), enforces every one via `medbrains_kernel::{Claims, require_permission}`, and exposes a 4-tab React 19 / Mantine 9 console using `@/components/ui`, RHF + Zod 4, TanStack Query, and `Modal` sign-offs.

## Why

Hospital deployments span cloud silos, on-premise VMs, bare-metal servers, and air-gapped sovereign appliances that cannot depend on live cloud license checks during clinical care. Expressing SOP commissioning as a validated DAG prevents skipped safety checks (such as TPM sealing or backup restore drills), integer minor-unit pricing avoids floating-point rounding drift and country lock-in, and hybrid Ed25519 + ML-DSA-65 leases keep offline hospital entitlements quantum-resistant and rollback-proof without blocking read-only statutory clinical archives.

## Rejected

- **Single-signature classical Ed25519 leases:** leaves long-lived air-gapped hospital appliances exposed to harvest-now/forge-later transitions without a second quantum-resistant signature.
- **Hardcoded GST / INR pricing math:** violates the world-ready rule (`check_world_literals.py`); declarative `TaxComponent` basis-point policies handle split taxes and zero-rated exports cleanly for any jurisdiction.
- **Adding Control Plane handlers directly inside `medbrains-server`:** would exceed the `medbrains-server` shell ceiling (`check_shell_size.py`) and bypass the kernel boundary; a dedicated `medbrains-control-plane-api` crate keeps the shell flat and kernel-compliant.
- **UI-only permission gating on `/control-plane`:** fails `check_permission_enforcement.py` and hides controls without server authority; every UI gate maps 1:1 to a `require_permission` check in `medbrains-control-plane-api`.
