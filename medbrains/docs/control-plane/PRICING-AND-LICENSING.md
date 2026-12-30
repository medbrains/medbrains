# Pricing and Licensing

MedBrains pricing uses simple "napkin math" that any clinic owner or hospital CFO can verify in 30 seconds. Every plan starts with a **14-day free trial (INR 0 / USD 0 due today)**.

For how bricks map to plans, see [Modules and Catalogs](./MODULES-AND-CATALOGS.md). For hardware purchase prices, see [Deployment and Hardware](./DEPLOYMENT-AND-HARDWARE.md).

---

## Track 1: Clinics & Diagnostics

Built for outpatient practices, standalone pharmacies, and diagnostic labs with **0 inpatient beds**. Hosted on **Shared Multi-Tenant Rust Cloud** with PostgreSQL 17 Row-Level Security (RLS) so small teams get hospital-grade software at fair monthly rates.

| Plan | Included Bricks | Included Staff | Monthly (INR) | Monthly (USD) |
| :--- | :--- | :--- | ---: | ---: |
| **Front-Desk Only** | `registration` (Patient Registration & UHID only) | Up to 10 staff | INR 499/mo | USD 9/mo |
| **Clinic Foundation** | `registration`, `opd`, `billing`, `pharmacy`, `lab` | Up to 10 staff | INR 1,000/mo | USD 19/mo |
| **Standalone Pharmacy / Lab** | Dedicated Pharmacy (POS + FEFO + Schedule H1/NDPS) or Diagnostic Lab (LIS + HL7/ASTM) | Up to 10 staff | INR 1,500/mo | USD 25/mo |
| **Extra Staff Packs** | Add capacity above 10 staff seats (billed in packs of 5) | +5 seats per pack | +INR 300/mo | +USD 5/mo |

- **Annual billing:** Save **15%** when billed annually.
- **Upgrade anytime:** Start with Front-Desk Only (INR 499/mo) and turn on OPD, Pharmacy, Lab, or IPD later with zero data migration.

---

## Track 2: Hospitals & Chains

Built for inpatient facilities from **10 beds up to 10,000 beds per campus** and **multi-campus chains up to 250 campuses**. Deploy on Dedicated Cloud, AWS Marketplace, MedBrains OS, or Turnkey Hardware.

### 1. Monthly Platform Base

| Plan | When It Applies | Monthly Base (INR) | Monthly Base (USD) | Included SLA |
| :--- | :--- | ---: | ---: | :--- |
| **Hospital Growth** | Single campus, under 150 beds, core inpatient bricks | INR 8,000/mo | USD 99/mo | Clinical Priority (99.95%) |
| **Hospital Enterprise** | 150+ beds, multi-campus chains, or advanced bricks (`ot`, `blood_bank`, `radiology`) | INR 25,000/mo | USD 299/mo | Mission-Critical Enterprise (99.99%) |

### 2. Progressive Per-Bed Bands

Like income tax brackets, each band applies only to the beds inside that bracket. Effective cost per bed drops automatically as you grow.

| Bed Band (Total Beds Across Organization) | Rate per Bed / Month (INR) | Rate per Bed / Month (USD) | Full-Band Cost (INR) |
| :--- | ---: | ---: | ---: |
| **Beds 1 – 100** | INR 220 | USD 3 | INR 22,000 |
| **Beds 101 – 500** | INR 180 | USD 2 | INR 72,000 |
| **Beds 501 – 1,000** | INR 140 | USD 2 | INR 70,000 |
| **Beds 1,001 – 5,000** | INR 100 | USD 1 | INR 400,000 |
| **Beds 5,001 – 10,000+** | INR 75 | USD 1 | INR 375,000 (for next 5,000) |

### 3. Volume and Billing Discounts

| Discount | Rule | How It Applies |
| :--- | :--- | :--- |
| **Multi-Campus Chain (3–9 campuses)** | **-10%** | Applied to monthly recurring software + metered add-ons |
| **Multi-Campus Chain (10+ campuses)** | **-20%** | Applied to monthly recurring software + metered add-ons |
| **Annual Billing** | **-15%** | Applied after any chain discount when billed annually |

### 4. Concrete Napkin-Math Examples (INR)

Each example below shows the exact formula used by the Control Plane quote engine (excluding optional PACS storage, RIS, mail, or one-time hardware). Per-bed/day uses a 30-day month.

| Scenario | Plan & Formula Breakdown | Monthly Total | Monthly Cost / Bed / Day | Annual Billing (-15%) | Annual Cost / Bed / Day |
| :--- | :--- | ---: | ---: | ---: | ---: |
| **50-bed Hospital** (1 campus) | Growth base `8,000` + `50 × 220` (`11,000`) | **INR 19,000/mo** | INR 12.67/bed/day | **INR 16,150/mo** | INR 10.77/bed/day |
| **250-bed Hospital** (1 campus) | Enterprise base `25,000` + `100 × 220` (`22,000`) + `150 × 180` (`27,000`) | **INR 74,000/mo** | INR 9.87/bed/day | **INR 62,900/mo** | INR 8.39/bed/day |
| **1,000-bed Tertiary Hospital** (1 campus) | Enterprise base `25,000` + `100 × 220` (`22,000`) + `400 × 180` (`72,000`) + `500 × 140` (`70,000`) | **INR 189,000/mo** | **INR 6.30/bed/day** | **INR 160,650/mo** | INR 5.36/bed/day |
| **5,000-bed Chain** (5 campuses × 1,000 beds) | Enterprise base `25,000` + first 1,000 beds (`164,000`) + `4,000 × 100` (`400,000`) = `589,000`, then `-10%` chain discount | **INR 530,100/mo** | INR 3.53/bed/day | **INR 450,585/mo** | INR 3.00/bed/day |
| **10,000-bed Chain** (10 campuses × 1,000 beds) | Enterprise base `25,000` + first 5,000 beds (`564,000`) + `5,000 × 75` (`375,000`) = `964,000`, then `-20%` chain discount | **INR 771,200/mo** | INR 2.57/bed/day | **INR 655,520/mo** | INR 2.19/bed/day |

> **Single 10,000-bed mega-campus (1 campus):** Without the multi-campus chain discount, subtotal is INR 964,000/mo (INR 3.21/bed/day), or INR 819,400/mo (INR 2.73/bed/day) billed annually.

---

## Heavy Add-Ons (Metered Separately)

Imaging archives, email hosting, and third-party telecom usage vary wildly by hospital. MedBrains meters them separately so clinics and small wards never subsidize CT/MRI storage or high-volume messaging.

| Add-On | Pricing (INR) | Pricing (USD) | Notes |
| :--- | :--- | :--- | :--- |
| **Radiology RIS & OHIF Viewer** | INR 2,500/mo | USD 35/mo | Modality worklist, DICOM integration, and browser-based OHIF viewer |
| **Encrypted Cloud PACS Storage** | INR 2,500/TB/mo | USD 30/TB/mo | TLS 1.3 + mTLS/WireGuard ingress, per-hospital CMEK encryption, zero public buckets |
| **Opt-in Hardened Stalwart Mail** | INR 1,500/mo hosted · **INR 0 self-hosted** | USD 19/mo hosted · **USD 0 self-hosted** | Dedicated hospital mail (v0.15.5) with DMARC `p=reject` and zero-PHI portal links |
| **SMS, WhatsApp & AI Wallet** | Prepaid wallet or Bring-Your-Own (BYO) keys | Prepaid wallet or BYO keys | Pass-through metered usage; zero markup when connecting your own provider account |

---

## SLA and Support Tiers

Every MedBrains subscription includes an explicit, written Service Level Agreement.

| SLA Tier | Included With | Uptime Target | Support Channels | Critical Response Target |
| :--- | :--- | :---: | :--- | :--- |
| **Standard** | Clinics & Diagnostics (Shared Cloud) | **99.5%** | AI Setup Helper + Ticket Support + Email | Next business hour |
| **Clinical Priority** | Hospital Growth (<150 beds) | **99.95%** | 24x7 Clinical Hotline + Named Onboarding Lead + Tickets | **< 15 minutes** |
| **Mission-Critical Enterprise** | Hospital Enterprise (150+ beds or chains) | **99.99%** | 24x7 Priority Hotline + Dedicated Solutions Architect + AWS Private Offers | **< 5 minutes** |

---

## Offline `.mblease v2` Licensing (Post-Quantum + TPM 2.0)

Hospitals running **MedBrains OS**, **Turnkey Hardware Appliances**, or **air-gapped data centers** cannot depend on an internet phone-home check to keep wards and OTs running. MedBrains solves this with `.mblease v2` offline license files.

### Cryptographic Design

- **Dual Post-Quantum Signatures:** Every `.mblease v2` file carries two independent signatures — classical **Ed25519** plus NIST **FIPS 204 ML-DSA-65** (post-quantum). Both signatures must verify against the MedBrains public key bundle.
- **TPM 2.0 Hardware Binding:** On-prem leases bind to the target server's **TPM 2.0 SHA-384** hardware identity so a lease cannot be copied onto unauthorized machines.
- **Anti-Rollback Watermark:** Each server tracks a monotonic timestamp watermark to detect clock tampering without needing an external time server.

### How Hospitals Verify Offline (Zero Internet Required)

1. **Collect Hardware Fingerprint:** During first boot, MedBrains OS outputs the server's TPM 2.0 SHA-384 identity string.
2. **Issue Lease in Control Plane:** An authorized org admin enters that fingerprint in Control Plane and downloads the signed `.mblease v2` JSON file (containing enabled bricks, bed limits, and valid-until timestamp).
3. **Transfer Offline:** Copy the file onto the hospital server over the local LAN or an approved USB drive.
4. **Local Verification:** MedBrains verifies both the Ed25519 and ML-DSA-65 signatures against the pinned public keys and checks the TPM 2.0 SHA-384 match locally in milliseconds.
5. **Public Independent Check:** IT and security auditors can also paste any `.mblease v2` file into the Control Plane **Lease Verifier** (no login required) or run the offline verifier CLI to confirm active bricks, expiry date, and signature validity.

---

## Related Guides

- [Control Plane Overview](./README.md)
- [Modules and Catalogs](./MODULES-AND-CATALOGS.md)
- [Deployment and Hardware](./DEPLOYMENT-AND-HARDWARE.md)
- [Procurement Cart and Approvals](./PROCUREMENT-CART-AND-APPROVALS.md)
