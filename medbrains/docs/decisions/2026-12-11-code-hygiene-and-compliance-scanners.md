---
date: 2026-12-11
title: Add cargo-machete, Trivy IaC, Knip, nightly cargo-mutants, and OWASP ZAP DAST to security CI
status: decided
area: ci
---

## What

Extend `.github/workflows/security.yml` with five pinned, checksum-verified security and code-hygiene jobs:

1. `cargo-machete` (`v0.10.1`) scanning unused direct Rust dependencies across `medbrains/` (report-only until the 68-crate / 116-dep baseline is cleared).
2. `trivy-iac` (`v0.76.2`) blocking HIGH/CRITICAL misconfigurations in `medbrains/Dockerfile` and `medbrains/Dockerfile.release` (clean today) and uploading SARIF for `medbrains/infra` Terraform/K8s findings.
3. `knip-web` (`knip@6.48.0`) auditing unused files, exports, and phantom/unused packages across `medbrains/` (report-only until baseline cleanup lands).
4. `cargo-mutants` (`v27.1.0`) running bounded nightly (`0 2 * * *`) and on-demand mutation testing against `medbrains-authz`, `medbrains-blood-bank`, and `medbrains-billing`.
5. `owasp-zap-baseline` (`zaproxy/action-baseline` `v0.15.0`) running passive DAST on nightly or `workflow_dispatch` runs when `ZAP_TARGET_URL` / `zap_target_url` is set.

Pair the workflow update with an auditor-facing control index in `medbrains/docs/compliance/SOC2-ISO27001-DPDP-CONTROLS.md`.

## Why

Existing security CI covered CVEs (`cargo-audit`, `pnpm audit`, `osv-scanner`), secrets (`trufflehog`), SAST (`codeql`, `semgrep`), and Checkov IaC, but left four gaps highlighted in SOC 2 CC6–CC8, ISO 27001 A.8, CERT-In VAPT, and 21 CFR Part 11 validation: unused/phantom dependencies bloating attack surface, Dockerfile/K8s/Terraform config checks via Trivy, test-effectiveness proof for safety- and billing-critical Rust crates, and repeatable staging DAST. Pinning release versions (>2 weeks old) with SHA256 checks matches the repo's supply-chain rules without slowing down pull requests.

## Rejected

- **Blocking PRs on `cargo-machete`, `knip`, and `medbrains/infra` Trivy immediately:** Rejected because the current checkout has 116 unused Rust deps, 96 unused web files, and 28 HIGH/CRITICAL Terraform findings; blocking before baseline burn-down would stall unrelated clinical PRs. Only Dockerfiles (0 HIGH/CRITICAL) block immediately.
- **Running `cargo-mutants` on every PR or every 4-hour advisory sweep:** Rejected because mutation compilation takes tens of minutes; scoping to the nightly `0 2 * * *` cron and `workflow_dispatch` keeps PR feedback fast.
- **Installing scanners via unpinned `cargo install` or floating `npx knip`:** Rejected because unpinned downloads violate MedBrains's supply-chain rules and add minutes of compilation per run.
