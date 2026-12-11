---
date: 2026-12-11
title: Failure: database reads collapsed errors via .fetch_*.await.ok()
status: decided
area: safety
---

## What

Extend `medbrains/scripts/check_query_collapse.py` to flag `.fetch_(all|optional|one)(..).await.ok()` (single-line, line-split, and nested-paren executor forms) and convert all 18 clinical sites across `medbrains-indent`, `medbrains-ipd`, `medbrains-lab`, `medbrains-opd`, `medbrains-order-basket`, and `medbrains-radiology` to propagate database errors with `.await?`. Write-path event enrichment reads run inside the active transaction before `tx.commit().await?` so enrichment failures roll back cleanly (while post-commit ReBAC authz grants intentionally remain post-commit and fail loud per `medbrains-authz-gate`). Four reviewed non-clinical fallback sites (`dlt.rs::lookup_template_for_send`, `email_stub.rs::load_email_config`, `ws.rs::tenant_of_scope`, `medbrains-tv/src/lib.rs::estimate_wait_minutes`) are explicitly recorded in `ACCEPTED` with their degradation rationales.

## Why

Turning a SQLx `Result` into `Option` via `.await.ok().flatten()` makes a database outage indistinguishable from a missing row. In `medbrains-order-basket`, a DB failure silently fell back to `0%` tax and a default pre-auth threshold instead of failing the cost preview; in OPD/IPD/Lab/Indent/Radiology clinical event enrichment, DB errors silently degraded clinical metadata to `"Unknown"` / `0` / `(None, None)`. Propagating with `?` preserves three-valued safety (present, absent, error) and prevents future regressions in CI (#6015, MB-294).

## Rejected

- Matching only `[^)]*` inside `.fetch_*(...)`: that would miss 3 clinical sites where the executor expression itself calls a helper such as `tenant_conn(...).await?`.
- Leaving `lookup_setting_decimal` returning `Option<Decimal>`: callers need to distinguish "setting not configured" (`Ok(None)`) from "database unreachable" (`Err(AppError)`).
