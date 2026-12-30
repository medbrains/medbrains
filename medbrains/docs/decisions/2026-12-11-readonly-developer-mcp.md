---
date: 2026-12-11
title: Developer MCP starts read-only over public docs and never touches PHI
status: decided
area: ai
---

## What

The MedBrains developer MCP server (MB-243; design in `medbrains/docs/plans/developer-mcp-spike.md`)
starts in Phase 1 as a local `stdio`, read-only resource server exposing only six
public repository sources: `AGENTS.md`, `ENGINEERING.md`, `RFCs/` (and `medbrains/RFCs/`),
`medbrains/docs/decisions/`, `medbrains/docs/openapi.json`, and
`medbrains/crates/medbrains-core/src/permissions.rs`. Zero runtime code ships in the
spike PR. Any future Phase 2 live query must route exclusively through
`medbrains-ai-gateway`, and Protected Health Information (PHI) is permanently excluded.

## Why

Developers and agents repeatedly need MedBrains' rules, ADRs, OpenAPI contract, and
Rust permission constants. Bounding Phase 1 to a canonicalised read-only allowlist of
public files delivers immediate value with minimal attack surface. Requiring
`medbrains-ai-gateway` for any future live query preserves complete mediation,
fail-closed authz (`allow`/`deny`/`unknown`), and audit logging
(`medbrains/RFCs/RFC-AI-GATEWAY.md`), while a permanent PHI ban ensures developer
tooling can never become a clinical data exfiltration path.

## Rejected

- **Unrestricted repo-wide MCP file/shell tools:** duplicate IDE tools while expanding
  blast radius over `.env` files, keys, and deployment scripts.
- **Direct staging or hospital PostgreSQL connections from MCP:** violate the kernel
  and AI-gateway boundary and risk leaking patient or tenant data.
- **Shipping runtime MCP code in the spike PR:** premature before the URI contract,
  allowlist, and Phase 2 gateway boundary are agreed.
