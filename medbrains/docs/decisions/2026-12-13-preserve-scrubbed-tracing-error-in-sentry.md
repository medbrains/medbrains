---
date: 2026-12-13
title: "Failure: preserve scrubbed tracing error fields in Sentry and isolate per-call nurse escalation"
status: decided
area: observability
---

## What
Extract `error` / `err` string fields from `event.extra` and `event.contexts["Rust Tracing Fields"]` inside `medbrains_error_tracking::scrub::scrub_event`, scrub them through `scrub_text()`, and append them to `event.message` before clearing `extra` and unknown contexts. In `nurse_call_escalation`, isolate each overdue call into `escalate_one` so a single call error never aborts escalation for remaining patients.

## Why
Sentry issue `MEDBRAINS-9` (`nurse call escalation pass failed`) arrived with no error cause because `sentry_tracing` records `tracing::error!(%error, ...)` in structured fields that `scrub_event` cleared unconditionally — affecting all 29+ background worker error logs across the server. Preserving the scrubbed error text keeps PHI guarantees intact (verified by `phi_tests.rs`) while making production incidents immediately diagnosable.

## Rejected
- Leaving `event.extra` or `Rust Tracing Fields` unstripped (would allow arbitrary structured fields containing PHI to reach Sentry).
- Manually rewriting 29+ `tracing::error!` call sites instead of fixing the central scrubber.
