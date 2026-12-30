---
date: 2026-12-11
title: Harden Terraform IaC against Trivy CRITICAL and HIGH misconfigurations
status: decided
area: infra
---

## What

Hardened nine Terraform modules under `medbrains/infra/terraform/modules/` to reduce `trivy config --severity CRITICAL,HIGH medbrains/infra` findings from 9 CRITICAL / 14 HIGH to **0 CRITICAL / 3 HIGH** (SOC 2 CC6, ISO/IEC 27001 A.8, and CERT-In VAPT readiness) without forcing destructive resource replacement on live infrastructure:

1. **Database egress lockdown (`aurora`, `patroni-cluster`):**
   - `aurora/main.tf`: narrowed RDS Proxy port 443 egress from `0.0.0.0/0` to `[data.aws_vpc.this.cidr_block]` (Secrets Manager VPC interface endpoint), with an optional `var.secrets_manager_egress_cidrs` override.
   - `patroni-cluster/main.tf`: removed plaintext HTTP (port 80) `0.0.0.0/0` egress and replaced `0.0.0.0/0` HTTPS egress with the regional AWS S3 managed prefix list (`data.aws_prefix_list.s3.id`) plus an optional `var.package_egress_cidrs` (default `[]`, rejecting `0.0.0.0/0` and `::/0`).
2. **Terraform state CMK encryption (`bootstrap`):**
   - `bootstrap/main.tf`: added a rotating customer-managed KMS key (`aws_kms_key.tf_state`, `enable_key_rotation = true`, 30-day deletion window) and attached `kms_master_key_id` to the Terraform state bucket, which stores generated database passwords and keys.
3. **Plan-time security guardrails (`eks`, `standalone-vm/aws-ec2`):**
   - `eks/cluster.tf`: added a `lifecycle { precondition }` blocking `var.environment == "prod"` clusters from exposing the Kubernetes API to `0.0.0.0/0`.
   - `standalone-vm/aws-ec2/main.tf`: added a `validation` rule on `var.ssh_allowed_cidrs` rejecting `0.0.0.0/0` and `::/0` (empty continues to pin the operator's `/32` IP), and exposed `var.egress_cidrs` for hospitals using an egress proxy.
4. **Justified inline `#trivy:ignore` annotations matching existing Checkov skips:**
   - **Intentionally public ALBs (`bridge-ingress`, `headscale` — `AWS-0053`):** both are internet-facing TLS 1.3 entrypoints for on-premise hospital clusters on external WANs. `bridge-ingress` defaults its security group to empty `allowed_cidrs` and rejects `0.0.0.0/0` / `::/0`; `headscale` restricts ingress to HTTPS/443 and DERP UDP/3478.
   - **Scoped / CNI-governed egress (`eks`, `headscale`, `standalone-vm/aws-ec2` — `AWS-0104`):** EKS worker egress is governed per pod via Cilium CNI NetworkPolicy; Headscale egress is already port-scoped to TCP/443 (Litestream S3, SSM, DERP map) and UDP/3478 (STUN); standalone hospital hosts dial runtime-configured SMTP/HL7/DICOM/ABDM/LDAP integrations.
   - **EKS dev public API (`eks` — `AWS-0040`, `AWS-0041`):** kept open for dev until CI/CD runners move in-VPC; prod `0.0.0.0/0` is blocked by the new lifecycle precondition.
   - **AWS S3 server access logs (`s3-access-logs` — `AWS-0132`):** AWS S3 does not support SSE-KMS on server access logging destination buckets; SSE-S3 (`AES256`) is mandatory.
   - **Public marketing site (`website` — `AWS-0011`, `AWS-0132`):** static GET/HEAD pages with no PHI behind CloudFront OAC; forms post to the app API, not this origin.

## Why

- Unrestricted `0.0.0.0/0` egress from database security groups (`aurora`, `patroni-cluster`) widens the data-exfiltration blast radius if a database node or proxy is compromised.
- Plaintext HTTP/80 egress on PostgreSQL replicas is unnecessary and invites MITM tampering of package metadata.
- Encrypting Terraform state with a rotating CMK gives independent KMS key rotation and CloudTrail decrypt auditing over state files containing generated secrets.
- Enforcing `0.0.0.0/0` rejection in Terraform `validation` and `lifecycle.precondition` blocks prevents accidental misconfiguration across both shared and private client environments.
- Mirroring existing Checkov design rationales with Trivy inline ignores prevents genuine misconfigurations from being buried in report-only SARIF noise.

## Rejected

- **Replacing `aws_security_group` or EC2/RDS force-new attributes:** modifying security group inline rules and S3 SSE configurations applies in place without replacing running databases, instances, or volumes. Force-new attributes (such as `associate_public_ip_address` or `performance_insights_kms_key_id` on existing instances) were intentionally left untouched.
- **Switching `s3-access-logs` to SSE-KMS:** AWS S3 rejects server access log delivery to SSE-KMS buckets, which would silently drop audit logs.
- **Blindly replacing `:latest` in `medbrains/infra/k8s/cronjobs/pgbackrest-restore-test.yaml`:** as recorded in `DECISIONS.md` (2026-11-17), `ghcr.io/medbrains/pgbackrest-restore-test` is built outside this repository; pinning an unverified tag or digest would break nightly WAL restore verification until an immutable digest is published from that image's build pipeline.
- **Bundling the remaining 3 public-asset HIGH findings (`static-assets/main.tf` and `s3/main.tf` static bucket) into this PR:** deferred to stay within the 10-file PR size gate (`check_pr_size.py`).
