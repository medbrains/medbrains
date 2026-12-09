---
date: 2026-12-09
title: Standalone public MedBrains Control Plane outside the hospital HIS
status: decided
area: control-plane
---

## What

Move MedBrains Control Plane into its own standalone public application (`medbrains/apps/control-plane/` web app and `medbrains/crates/medbrains-control-plane-server/` HTTP server) with zero dependency on any hospital HIS server or hospital tenant database.

The standalone Control Plane follows a multi-product account model (like Microsoft 365 / Azure Admin Center):
- **Guest / public mode (no login required):** hospital discovery intake, Standalone vs Scalable cluster architecture sizing, live cloud & bare-metal pricing, 4-axis quotes, and `.mblease` verification.
- **Self-service product sign-up:** anyone creates a MedBrains Control Plane account + organization (Argon2id + HttpOnly session cookie), enables MedBrains products (HIS, Hardened Stalwart Mail, Edge & Devices, PACS, MedBrains OS), creates one or many deployments, downloads `.env` / Helm `values.yaml` deploy kits, and issues signed hybrid Ed25519 + ML-DSA-65 `.mblease` v2 licenses for local on-prem servers.

## Why

Control Plane is MedBrains's product onboarding, licensing, and fleet-management portal — it is not part of any single hospital's HIS. Requiring a hospital HIS staff login prevented prospective hospitals and IT teams from signing up, sizing deployments, or issuing offline on-prem `.mblease` licenses before a hospital instance exists.

## Rejected

- **Keeping `/control-plane` inside `medbrains/apps/web` behind hospital HIS login:** couples product sign-up and multi-hospital licensing to a single hospital tenant's database and auth session.
- **Sharing hospital `users` / `tenants` tables for Control Plane accounts:** blurs clinical PHI boundaries with commercial/fleet administration; Control Plane keeps its own isolated account, organization, deployment, and lease store.
