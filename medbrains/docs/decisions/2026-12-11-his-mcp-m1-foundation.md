---
date: 2026-12-11
title: Expose HIS MCP server M1 foundation over medbrains-ai tools with three-valued kernel authz
status: decided
area: ai
---

## What

1. **HIS MCP Server M1 Foundation (`crates/medbrains-ai/src/mcp.rs`):** Defines the Streamable HTTP MCP (`2025-03-26`) handshake, discovery payload, typed registry, and permission/authz policy boundary for the six M1 `medbrains-ai` `rig::tool::Tool`s (`get_patient_overview`, `check_drug_safety`, `draft_prescription`, `aggregate`, `list_apis`, and `query` gated by `ai.assistant.query`). Enforces `ToolMode::{ReadOnly, DraftOnly}`, PHI-redacted/AI-provenance metadata, `ActingAgent` attribution, and three-valued kernel authorization (`Outcome::{Allow, Deny, Unknown}` via `medbrains_kernel::authz::permission_outcome`). A follow-up PR wires the `/api/mcp` JSON-RPC router and `rig` dispatch.
2. **Two-profile AI & Indian open-weight voice stack:** Mumbai Amazon Bedrock (`ap-south-1`, `openai.gpt-oss-120b-1:0` / `20b`) for zero-GPU cloud testing; Silero VAD + Apache 2.0/MIT Indian STT (`SraVaani-1.0` / `IndicConformer 600M` / `Maya Transcribe`), `Sarvam 30B`, `Gemma 4 26B A4B`, and `IndicF5` / `Indic Parler-TTS` / `Maya 2 Native` for on-prem hospital appliances.

## Why

- Delivers Phase M1 of `RFC-HOSPITAL-OS.md §8f` in reviewable slices without duplicating clinical safety, PHI redaction, or RLS logic, and without adding `Cargo.lock` dependencies.
- Keeps cloud testing India-resident and cheap while locking the open-weight appliance profile.

## Rejected

- **Separate direct-SQL MCP daemon:** Bypasses kernel permissions, RLS, PHI redaction, and `ActingAgent` audits.
- **Collapsing permission checks to `bool` (`is_ok()`/`unwrap_or(false)`):** Masks missing tenant/authz context as a refusal instead of surfacing `Outcome::Unknown`.
- **Direct clinical writes over MCP in M1:** Violates `RFC-HOSPITAL-OS §8h` ("AI proposes; people decide").
