---
date: 2026-12-11
title: Failure: database reads collapsed errors via .fetch_*.await.ok()
status: decided
area: safety
---

## What

Extend `medbrains/scripts/check_query_collapse.py` to flag `.fetch_(all|optional|one)(..).await.ok()` (single-line, line-split, and nested-paren executor forms) and eliminate all 18 clinical sites across `medbrains-indent`, `medbrains-ipd`, `medbrains-lab`, `medbrains-opd`, `medbrains-order-basket`, and `medbrains-radiology`. Write-path event enrichment reads now run inside the transaction before `tx.commit().await?` so a DB failure rolls back cleanly rather than returning an error for an already-committed operation; `medbrains-opd`'s post-commit `announce_visit_closed` logs `tracing::warn!` on enrichment error instead of failing a committed visit close. Four reviewed non-clinical fallback sites (`dlt.rs::lookup_template_for_send`, `email_stub.rs::load_email_config`, `ws.rs::tenant_of_scope`, `medbrains-tv/src/lib.rs::estimate_wait_minutes`) are explicitly recorded in `ACCEPTED` with their degradation rationales.

## Why

Turning a SQLx `Result` into `Option` via `.await.ok().flatten()` makes a database outage indistinguishable from a missing row. In `medbrains-order-basket`, a DB failure silently fell back to `0%` tax and a default pre-auth threshold instead of failing the cost preview; in OPD/IPD/Lab/Indent/Radiology clinical event enrichment, DB errors silently degraded clinical metadata to `"Unknown"` / `0` / `(None, None)`. Propagating with `?` preserves three-valued safety (present, absent, error) and prevents future regressions in CI (#6015, MB-294).

## Rejected

- Matching only `[^)]*` inside `.fetch_*(...)`: that would miss 3 clinical sites where the executor expression itself calls a helper such as `tenant_conn(...).await?`.
- Leaving `lookup_setting_decimal` returning `Option<Decimal>`: callers need to distinguish "setting not configured" (`Ok(None)`) from "database unreachable" (`Err(AppError)`).
