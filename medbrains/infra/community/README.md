# MedBrains Community Forum (`community.medbrains.in`)

Self-hosted official ARM64 [Discourse](https://www.discourse.org/) deployment for hospital
admins, clinicians, and self-hosters running MedBrains.

## 1. Host & Sizing (AWS Graviton)

- **Instance:** EC2 `t4g.small` (ARM64 Graviton, 2 vCPU, 2 GiB RAM) in `ap-south-1`.
- **Disk:** 30 GiB `gp3` EBS root volume + 2 GiB swapfile (`/swapfile`, `swappiness=10`)
  so Docker rebuilds and Sidekiq bursts never OOM.
- **OS & Runtime:** Ubuntu 24.04 LTS (arm64) + Docker CE + official
  `discourse/discourse_docker` (supports `linux/arm64` natively).
- **Backups:** Enable Discourse automated daily S3 backups to a dedicated encrypted bucket
  with lifecycle retention (30 days daily, 12 months monthly).

## 2. Bootstrap & Upgrades

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-discourse-swap.conf
sudo sysctl -w vm.swappiness=10
sudo git clone https://github.com/discourse/discourse_docker.git /var/discourse
sudo cp app.yml.example /var/discourse/containers/app.yml
sudo chmod 600 /var/discourse/containers/app.yml
# Fill in SMTP, developer emails, and S3 backup credentials in app.yml
cd /var/discourse
sudo ./launcher bootstrap app && sudo ./launcher start app
```

Upgrades run in place via `cd /var/discourse && sudo git pull && sudo ./launcher rebuild app`
or through `/admin/upgrade` for minor Discourse updates.

## 3. Email (Amazon SES SMTP)

- Region: `ap-south-1` (`email-smtp.ap-south-1.amazonaws.com`, port `587`, STARTTLS).
- Verify `community.medbrains.in` in SES with DKIM (`CNAME` records), SPF (`include:amazonses.com`),
  and DMARC (`v=DMARC1; p=quarantine; rua=mailto:dmarc@medbrains.in`).
- Store the SES IAM SMTP user/password only in `/var/discourse/containers/app.yml` on the
  host (never in git). Configure SES bounce/complaint notifications to keep deliverability clean.

## 4. Cloudflare Proxy & TLS

- DNS: `A` / `AAAA` for `community.medbrains.in` set to **Proxied** (orange cloud).
- SSL/TLS mode: **Full (strict)** with a 15-year Cloudflare Origin Certificate installed at
  `/var/discourse/shared/standalone/ssl/ssl.crt` and `ssl.key` (or Let's Encrypt on 443).
- `templates/cloudflare.template.yml` is enabled in `app.yml.example` so Discourse logs real
  visitor IPs and rate-limits accurately.
- **Disable** Cloudflare Rocket Loader and Auto Minify for `community.medbrains.in` (they
  break Discourse's Ember bundle). Add a WAF rate-limit rule on `/session` and `/u`.

## 5. Categories & MedBrains Theme Tokens

Seed these top-level categories during first-run setup:
- **Announcements** (staff-only topics: releases, security advisories, maintenance)
- **Clinical Workflows** (OPD, IPD, pharmacy, lab, billing, NABH/ABDM setups)
- **Self-Hosting & Ops** (Docker, PostgreSQL 17, backups, hardware, ARM64)
- **Country Packs & Interop** (FHIR R4, ABDM, NHCX, regional rules)
- **Feature Ideas** (voting plugin enabled) and **Bug Reports** (repro template)

Align the Discourse colour palette with the locked MedBrains design system (2026-10-24):
- **Primary:** `#0F62FE` (`--mb-primary`), light links `#0043CE`, dark links `#78A9FF`
- **Accents:** secondary purple `#851B7F` (badges/highlights only), live/solved green `#42BE65`
- **Light surfaces:** `#FFFFFF` / `#F3F5F9`; text `#0B1220`, muted `#5D677A`, border `#DDE2EA`
- **Dark surfaces (default):** neutral greys `#111315` / `#17191C` / `#1C1F23` (**never navy**);
  text `#E6E8EB`, muted `#A9AFB7`, border `#30343A`
- **Typography & shape:** MedBrains Sans + IBM Plex Mono, sharp corners (`border-radius: 0`).

## 6. Zero-PHI Posting Rule (Mandatory)

`community.medbrains.in` is a **public support forum**, not a clinical system:
- Display a permanent site banner and composer notice prohibiting any Protected Health
  Information (PHI): no real patient names, UHIDs, ABHA IDs, phone numbers, lab reports,
  prescriptions, DICOM frames, or unredacted hospital screenshots.
- Require synthetic/redacted screenshots and anonymised logs in every bug report template.
- New accounts start at Trust Level 0 with image uploads queued for moderation until TL1.
- If PHI is ever posted, moderators **permanently delete the post and its edit history**
  immediately, purge any uploaded attachment from S3/disk, and notify `security@medbrains.in`.
