# SOC 2, ISO 27001:2022, CERT-In, DPDP & 21 CFR Part 11 Control Map

Last updated: 2026-12-11. Companion to [`EVIDENCE-PACK.md`](EVIDENCE-PACK.md). Maps MedBrains's **live automated CI, code, and infrastructure controls** to auditor criteria so evidence collection points to exact files and workflows.

> **Audit scope note:** Automated checks prove control *design* and *continuous technical enforcement*. Type II, ISO 27001 certification, CERT-In VAPT, DPDP compliance, and 21 CFR Part 11 validation also require organizational records (approved policies, access-review sign-offs, independent pen tests, DPO/CERT-In registrations, and CSV/IQ-OQ-PQ protocols).

## 1. SOC 2 Trust Services Criteria (CC6, CC7, CC8)

| Criterion | Control Objective | Live Repo & CI Evidence | Automated Verification |
|---|---|---|---|
| **CC6.1** | Logical access, RBAC/ReBAC, tenant isolation, encryption at rest | `medbrains/crates/medbrains-core/src/permissions.rs`, `medbrains/crates/medbrains-authz/`, `medbrains/infra/spicedb/`, `medbrains/infra/terraform/modules/kms/`, `medbrains/crates/medbrains-db-migrations/src/migrations/0981_app_role_without_rls_bypass.sql` | `scripts/check_permission_enforcement.py`, `medbrains/scripts/check_authz_collapse.py`, `scripts/check_rls.py`, `scripts/check_encryption_at_rest.py`, `.github/workflows/spicedb-validate.yml` |
| **CC6.6** | Network boundary & egress protection | `medbrains/infra/terraform/`, `medbrains/infra/k8s/`, Caddy TLS / Pingora edge | `scripts/check_egress_allowlist.py`, `.github/workflows/security.yml` (`iac-compliance`, `trivy-iac`) |
| **CC6.7** | Encryption in transit & key hygiene | `medbrains/crates/medbrains-crypto/`, Caddy TLS, KMS CMKs | `medbrains/scripts/check_pq_tls.py`, `medbrains/scripts/check_raw_key_bytes.py`, `trivy-iac` |
| **CC6.8** | Prevention of unauthorized/vulnerable software | `medbrains/deny.toml`, `medbrains/supply-chain/new-dependencies.toml`, `.github/dependabot.yml` | `.github/workflows/security.yml` (`cargo-audit`, `cargo-deny`, `pnpm-audit`, `website-audit`, `osv-scanner`, `dependency-review`, `supply-chain`, `cargo-machete`, `knip-web`) |
| **CC7.1** | Vulnerability detection & configuration scanning | `.github/workflows/security.yml`, `.github/workflows/sonarqube.yml`, `.github/workflows/fuzz.yml` | `codeql`, `semgrep` (digest-pinned), `secrets-scan` (TruffleHog), `os-image-cves` (Cosign-verified OS SBOM), `iac-compliance` (Checkov), `trivy-iac`, `owasp-zap-baseline` (staging DAST), `workflow-audit` (`zizmor`) |
| **CC7.2** | Security & PHI access logging, anomaly alerting | `medbrains/crates/medbrains-server-core/src/middleware/access_log.rs`, hash-chained `audit_log` + `audit_chain_verifications`, `medbrains/infra/terraform/envs/medbrains-in/ops.tf` | `medbrains/scripts/check_phi_audit_coverage.py`, `scripts/check_audit_coverage.py`, `scripts/check_tracing_spans.py` |
| **CC7.3–7.5** | Incident response & recovery | `medbrains/docs/compliance/INCIDENT-RESPONSE.md`, `medbrains/docs/ops/BACKUP-RESTORE.md`, `medbrains/deploy/standalone/medbrains-pg-backup*` | Nightly backup timers + restore drill runbook (organizational tabletop & contacts tracked in `EVIDENCE-PACK.md`) |
| **CC8.1** | Change management, review, build integrity | `.github/PULL_REQUEST_TEMPLATE.md`, `.github/CODEOWNERS`, `.github/workflows/ci.yml`, `.github/workflows/release.yml` | `medbrains/scripts/check_pr_evidence.py`, `medbrains/scripts/check_pr_size.py`, `medbrains/scripts/check_decisions.py`, `scripts/check_supply_chain.py`, `scripts/check_migration_immutable.py`, `medbrains/scripts/check_workflows_and_shell.py`, CycloneDX `sbom` (90d), Cosign release signing |

## 2. ISO/IEC 27001:2022 Annex A Mapping

| Annex A Control | Domain | Primary MedBrains Evidence |
|---|---|---|
| **A.5.15–A.5.18** | Access control & identity lifecycle | `medbrains-auth`, `medbrains-mfa`, `medbrains-sso-login`, `medbrains-authz`, `docs/compliance/ACCESS-REVIEW.md` |
| **A.8.2–A.8.3** | Privileged & information access restriction | Rust permission constants + SpiceDB ReBAC + `check_authz_collapse.py` + `check_rls.py` + `check_ui_permission_match.py` |
| **A.8.7–A.8.8** | Malware & technical vulnerability management | `security.yml`: `cargo-audit`, `cargo-deny`, `pnpm-audit`, `osv-scanner`, `os-image-cves`, `semgrep`, `codeql`, `trivy-iac`, `iac-compliance`, `owasp-zap-baseline`, `sbom` |
| **A.8.9** | Configuration management | `medbrains/infra/terraform/`, `medbrains/Dockerfile*`, `medbrains/os/`, `trivy-iac`, `iac-compliance` |
| **A.8.11–A.8.12** | Data masking & DLP | `medbrains/docs/DLP.md`, `docs/compliance/data-masking-redaction-control-plan.md`, `check_field_classes.py`, `check_redaction_masking.py`, `check_llm_redaction.py`, `check_no_card_logging.py` |
| **A.8.13** | Information backup | `medbrains-pg-backup*`, WAL-G setup, SSE-KMS backup bucket (`ops.tf`), `docs/ops/BACKUP-RESTORE.md` |
| **A.8.15–A.8.16** | Logging & monitoring | Hash-chained `audit_log`, `access_log.rs`, `ops.tf` CloudWatch alarms, `medbrains-host-check*` |
| **A.8.20–A.8.22** | Network security & segregation | Per-hospital isolated deployment topology, `check_egress_allowlist.py`, `trivy-iac` SG/EKS checks |
| **A.8.24** | Use of cryptography | KMS CMKs, Argon2id, Ed25519 JWT, NHCX JWE/JWS (`medbrains-crypto`), `check_pq_tls.py`, `check_encryption_at_rest.py` |
| **A.8.25–A.8.32** | Secure SDLC, testing & change control | `ci.yml`, `security.yml`, `cargo-mutants` (nightly safety-critical mutation testing), `cargo-machete`, `knip-web`, `check_supply_chain.py`, `.sqlx/` compile-time SQL |

## 3. CERT-In, DPDP Act 2023 & 21 CFR Part 11 Mapping

| Regulation | Requirement | Technical Control in Repo | Operational / Remaining Gap |
|---|---|---|---|
| **CERT-In Directions (2022)** | 6-hour incident reporting; 180-day log retention in India; periodic VAPT & SBOM | `docs/compliance/INCIDENT-RESPONSE.md`, `check_region_pinning.py`, CycloneDX `sbom` job, `security.yml` SAST/SCA/IaC + `owasp-zap-baseline` DAST | Register CERT-In PoC; commission CERT-In empanelled VAPT; enforce ≥180-day rolling log retention policy across prod hosts |
| **DPDP Act 2023 (India)** | Verifiable consent, purpose limitation, India residency, data minimization, breach notice | `medbrains-consent` (`patient_consents`, `consent_records`, `consent_audit_log`), `0996_marketing_consent.sql`, `check_region_pinning.py`, `check_field_classes.py`, `check_llm_redaction.py`, `check_phi_audit_coverage.py` | Appoint DPO/Grievance Officer; publish Privacy Notice; complete verified Data Principal erasure workflow (`docs/CERTIFICATION-READINESS.md` §4) |
| **21 CFR Part 11 (Clinical Research)** | §11.10(a) system validation, §11.10(e) tamper-evident audit trails, §11.10(g) authority checks, §11.50/§11.200 electronic signatures | Compile-time SQL (`.sqlx/`), immutable migrations, nightly `cargo-mutants` on `medbrains-authz` / `medbrains-blood-bank` / `medbrains-billing` (§11.10(a)); hash-chained `audit_log` + `audit_chain_verifications` (§11.10(e)); SpiceDB ReBAC + Rust RBAC (§11.10(g)) | Add step-up re-authentication & printed-name/meaning/timestamp cryptographic binding for clinical-trial e-signatures (§11.50/§11.200); ship formal IQ/OQ/PQ release validation records |

## 4. Auditor Evidence Quick-Pull Commands

```bash
python3 medbrains/scripts/check_workflows_and_shell.py      # CI workflow & shell lint gate
python3 scripts/check_supply_chain.py workflows             # Locked builds + 7-day cooldown gate
python3 scripts/check_rls.py                                # PostgreSQL RLS coverage
python3 scripts/check_permission_enforcement.py             # Backend RBAC/permission coverage
python3 medbrains/scripts/check_authz_collapse.py           # Fail-closed 3-state authz check
python3 medbrains/scripts/check_phi_audit_coverage.py       # PHI read audit coverage
```
