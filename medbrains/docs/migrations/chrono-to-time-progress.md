---
date: 2026-11-20
title: chrono → time migration, progress
---

# chrono → `time` migration: progress

The plan and method are the `docs/DECISIONS.md` rows dated 2026-11-20 and 2026-12-06.
Every batch keeps `crates/medbrains-core/tests/golden/wire_format.txt` byte-identical, and
asserts the golden lines it reproduces in the migrated crate's own tests.

## Done

| Batch | Crates | Notes |
|---|---|---|
| 1 (2026-12-06) | `medbrains-api-keys`, `medbrains-error-tracking`, `medbrains-offline-core` | chrono was declared but never used; dependency removed |
| 1 (2026-12-06) | `medbrains-adapter-sdk`, `medbrains-bridge` | HL7 `TS` (`utc.format[%Y%m%d%H%M%S]`) via `hl7::timestamp`; the `pub use chrono` re-export (unused) removed |
| 1b (2026-12-06, separate PR for the 10-file limit) | `medbrains-abdm`, `medbrains-abdm-fake-gateway` | ABDM `TIMESTAMP` header (`rfc3339_millis_z`) via `abha::timestamp`; birth dates via `time::Date` |
| 2 (2026-12-08) | `medbrains-loadtest`, `medbrains-edge` | Loadtest UTC date/year helpers; edge Merkle chain hashes `format_utc_rfc3339(..., "+00:00")` and serializes `Z` with 0/3/6/9-digit fractions, verified against a 4-entry chrono-written chain |

Behaviour change in batch 1: the bridge reads the worklist's `collected_at` with strict
RFC 3339 (`time`), where chrono also took a space for `T`
(`parse.utc.json[2026-11-20 05:30:00Z]` in the golden). The only producer is the server's
chrono serialiser, which always writes the canonical form, so nothing it sends is refused.

## Next: no sqlx dependency (2 left)

| Crate | Why it waits |
|---|---|
| `medbrains-fhir` | 12 lines across 11 files; check which server crates read its date fields |
| `medbrains-ai-eval` | passes `NaiveDate` to `medbrains_core::ai_redact::Redactor`; moves with `medbrains-core` |

## Then: the sqlx cut-over (131 crates)

Every other crate depends on sqlx. In sqlx 0.8, enabling `time` anywhere switches every
`query!` macro to `time` types across the workspace, so these move together in one cut-over
(or crate by crate after sqlx 0.9's `[macros.preferred-crates]`).

## Regenerate this list

```sh
cd medbrains
for f in $(git ls-files '*Cargo.toml' | grep -v '^Cargo.toml$' | grep -v '^vendor/'); do
  grep -q '^chrono' "$f" && { grep -q sqlx "$f" && echo "sqlx $(dirname "$f")" || echo "none $(dirname "$f")"; }
done | sort
```
