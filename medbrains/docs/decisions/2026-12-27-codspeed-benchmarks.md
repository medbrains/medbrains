---
date: 2026-12-27
title: Benchmark the HL7 result path and the AI redaction layer with CodSpeed on every pull request
status: proposed
area: ci
---

## What

1. divan benchmarks, through `codspeed-divan-compat` as a dev-dependency only: `medbrains-adapter-sdk/benches/hl7.rs` (MLLP unframing, HL7 v2 parsing, ORU mapping to lab results, escape decoding) and `medbrains-core/benches/ai_redact.rs` (a redaction session per question, nursing note, billing note, JSON record and long context; rehydration; withholding restricted classes).
2. `make bench-build`, `make bench-run` and `make bench` in `medbrains/Makefile`, with the crates in `BENCH_CRATES`.
3. `.github/workflows/codspeed.yml` runs them in CPU simulation on pushes to `main` and on ready pull requests into `main`, authenticated with OIDC, and CodSpeed posts a report comparing each benchmark with `main`.

## Why

- Every analyser result goes through the HL7 parser and ORU mapper, and every AI call waits on redaction before it can start; both are pure CPU work that a pull request can slow down without any test failing.
- CPU simulation counts instructions rather than timing them, so results are the same from run to run on shared `ubuntu-latest` runners and a small regression is visible.
- The first runs show redaction costs about 30 ms of simulated CPU per text, and nearly all of it is compiling regexes on each call (`Redactor::redact_fields`, and `known_regex` twice per `redact`), not matching. The benchmarks are the baseline for working on that.

## Rejected

- Walltime on shared runners: too noisy to compare one pull request against `main`.
- Benchmarking the HTTP server end to end: needs PostgreSQL and SpiceDB in CI, and measures the database more than our code; the two library paths are where our own CPU time goes.
- Benchmarking the ASTM parser: it lives in the `medbrains-bridge` binary crate, so benches cannot link it until it moves into `medbrains-adapter-sdk` (the fuzz target notes the same).
