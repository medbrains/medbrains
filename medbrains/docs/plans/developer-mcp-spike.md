# Developer MCP Spike — Read-Only Repo Docs (MB-243)

Design spike only; zero runtime code ships in this PR. Defines the scope, resource
URIs, and security boundaries for a local, read-only Model Context Protocol (MCP)
server giving coding agents and IDEs structured access to MedBrains' public docs.

## 1. Phase 1 Scope: Public Read-Only Resources

Phase 1 runs locally over `stdio` only, with zero write tools, zero shell execution,
zero database connections, and zero outbound network calls.

| Resource URI | Repository Source | Purpose |
|---|---|---|
| `medbrains://docs/agents` | `AGENTS.md` | Compact engineering and safety rules |
| `medbrains://docs/engineering` | `ENGINEERING.md` | Canonical full engineering guide |
| `medbrains://rfc/{name}` | `RFCs/*.md`, `medbrains/RFCs/*.md` | Architecture and module RFCs |
| `medbrains://decisions/{slug}` | `medbrains/docs/decisions/*.md` | Architecture decision records (ADRs) |
| `medbrains://api/openapi` | `medbrains/docs/openapi.json` | Generated REST API specification |
| `medbrains://authz/permissions` | `medbrains/crates/medbrains-core/src/permissions.rs` | Canonical permission registry |

**Read-only controls:**
- Explicit allowlist of the six roots above; any other path fails closed (`denied`/`not_found`).
- Canonical path verification rejects `..` traversal and symlink escapes outside the allowlist.
- Bounded response size and bounded directory listings (no unbounded memory reads).
- Secrets, `.env*`, Ansible vaults, Terraform state, and `.sqlx` caches are excluded by construction.

## 2. Permanent PHI Exclusion

The developer MCP server **never** accesses Protected Health Information (PHI),
hospital PostgreSQL databases, clinical replicas, backups, logs, or tenant records —
not in Phase 1, not in Phase 2, and not in any future developer tooling release.

## 3. Phase 2 Boundary: Gateway-Only Live Queries

Any future live, non-PHI metadata query (e.g., staging health or synthetic-tenant
contract checks) must route exclusively through `medbrains-ai-gateway`
(`medbrains/RFCs/RFC-AI-GATEWAY.md`):
- Zero direct database, SpiceDB, or internal service connections from MCP.
- Enforced gateway authz (`allow` / `deny` / `unknown`, fail-closed), rate limits,
  audit logs, and PII/PHI redaction filters.
- Requires a separate security review and ADR before any Phase 2 code lands.

## 4. Exit Criteria Before Implementation

1. Confirm the Phase 1 URI table and allowlist with maintainers.
2. Place the server outside `medbrains-server-core` and outside hospital release artifacts.
3. Ship unit tests proving symlink escape, `..` traversal, and unlisted reads all fail closed.
