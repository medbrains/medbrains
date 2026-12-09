---
title: "MedBrains Control Plane: self-service hospital setup, modular bricks, and offline post-quantum licensing"
description: "How MedBrains Control Plane ends hospital software friction: Patient Registration from INR 499/mo, modular bricks, and scaling up to 10,000+ beds."
summary: "Buying hospital software usually takes months of demos, hidden AMC quotes, and painful data lock-in. MedBrains Control Plane puts sizing, module-level pricing (from INR 499/mo Patient Registration Only and INR 1,000/mo Clinic Foundation to progressive per-bed tiers for 10,000-bed chains), per-brick catalog setup, hardware carts, CFO approvals, and offline Ed25519 + ML-DSA-65 .mblease v2 licensing into one public portal with zero hospital PHI."
date: 2026-12-09
category: technology
seoTitle: "MedBrains Control Plane: Modular HIS Pricing & Setup"
featured: true
tags: ["Control Plane", "Hospital IT", "Pricing", "Post-Quantum", "Rust", "AWS Marketplace", "PACS"]
sources:
  - title: "NIST. FIPS 204, Module-Lattice-Based Digital Signature Standard (ML-DSA)"
    url: "https://csrc.nist.gov/pubs/fips/204/final"
  - title: "RFC 8032. Edwards-Curve Digital Signature Algorithm (EdDSA / Ed25519)"
    url: "https://datatracker.ietf.org/doc/html/rfc8032"
  - title: "Shopify Engineering. Rewriting Shopify's Storefront Renderer in Rust (Dec 2026)"
    url: "https://shopify.engineering/rust"
  - title: "PostgreSQL 17 Documentation. Row Security Policies"
    url: "https://www.postgresql.org/docs/17/ddl-rowsecurity.html"
faq:
  - q: "Can a clinic start with Patient Registration only without buying a full HIS?"
    a: "Yes. In MedBrains Control Plane, Patient Registration & UHID has zero dependencies and starts at INR 499/month (USD 9/month) on shared Rust cloud after a 14-day free trial. You can switch on OPD, Billing, Pharmacy, or Lab anytime with zero migration."
  - q: "How can MedBrains offer Clinic Foundation at INR 1,000/month without cutting corners on reliability?"
    a: "MedBrains is written in compiled Rust with PostgreSQL 17 row-level security (RLS). One shared Rust cluster safely serves hundreds of small clinics with low CPU overhead, delivering the exact same clinical safety engine used by large multi-specialty hospitals."
  - q: "How does pricing work for 1,000-bed hospitals or multi-hospital chains?"
    a: "Hospitals use transparent progressive per-bed tiers that drop automatically at 100, 500, 1,000, and 5,000+ beds, plus 10-20% chain discounts and 15% annual savings. A 1,000-bed tertiary hospital averages roughly INR 6.30 per bed per day, with 99.99% SLA options and AWS Marketplace, MedBrains OS, or turnkey hardware deployment."
  - q: "How do I test the live MedBrains HIS demo right now?"
    a: "Open https://app.medbrains.in/login and sign in with Hospital Code DEFAULT, Username admin, and Password medbrains123 — or configure your own 14-day free trial directly at https://control.medbrains.in/."
cover:
  src: ./images/medbrains-control-plane-self-service-hospital-deployment.png
  alt: "Miniature architectural diorama of a dark Control Plane console clicking glowing blue modular clinical bricks into place, linked to a neighborhood clinic, a sealed edge hardware server with a purple cryptographic shield, and a modern hospital campus"
---

Most hospital software buying feels broken before a single nurse ever logs in.

A clinic owner who only wants clean front-desk patient registration gets dragged into three sales calls and quoted a bloated annual package. A 1,000-bed hospital CFO asks for a simple five-year cost estimate and receives an opaque spreadsheet that hides PACS storage, annual maintenance hikes, and data-exit fees.

We built **[MedBrains Control Plane](https://control.medbrains.in/)** to remove that friction completely.

It is a standalone public platform — completely separate from every hospital HIS login, holding **zero patient health information (PHI)** — where any clinic, pharmacy, diagnostic lab, nursing home, or 10,000-bed hospital chain can size its infrastructure, pick exact modules, verify transparent monthly math, route internal CFO approvals, and launch a 14-day free trial without waiting on sales.

---

## Try it right now (zero wait)

You have two instant ways to explore MedBrains today:

- **Self-Onboard & Price Your Setup:** Open **[control.medbrains.in](https://control.medbrains.in/)** — configure as a guest with zero login, see live monthly math, and finish creating your account only at the end.
- **Try the Live HIS Sandbox Immediately:** Open **[app.medbrains.in/login](https://app.medbrains.in/login)** and sign in with:
  - **Hospital Code:** `DEFAULT`
  - **Username:** `admin`
  - **Password:** `medbrains123`

---

## Two clear tracks — same Rust engine underneath

Healthcare teams do not all buy the same way, and a 1,000-bed medical center should never feel like it is looking at a cut-down clinic tool. MedBrains Control Plane separates the experience into two honest tracks running the exact same compiled Rust and PostgreSQL 17 engine:

1. **Clinics & Diagnostics (Shared Rust Cloud, 99.5% SLA):**
   - **Front-Desk Only (`registration` brick):** **INR 499/mo** (USD 9/mo) — UHID, walk-in queue, DPDP consent, thermal/A4 receipts.
   - **MedBrains Clinic Foundation (`registration`, `opd`, `billing`, `pharmacy`, `lab`):** **INR 1,000/mo** (USD 19/mo) for up to 10 staff.
   - Because Rust + PostgreSQL 17 RLS runs lean (half the CPU and 2–3× lower latency than legacy stacks), one shared multi-tenant cluster safely hosts hundreds of clinics without sacrificing clinical safety or margins.

2. **Hospitals & Chains (10 to 10,000+ Beds per Campus & up to 250 Campuses):**
   - **Hospital Growth (10–100 beds):** INR 8,000/mo base + progressive bed tiers + **99.95% Clinical Priority SLA** (24×7 clinical hotline, named onboarding lead).
   - **Hospital Enterprise (100–10,000+ beds & chains):** INR 25,000/mo base + progressive bed bands (`INR 220` → `180` → `140` → `100` → `75`/bed/mo) + automatic **10–20% multi-campus chain discounts** and **15% annual savings** + **99.99% Mission-Critical SLA**.
   - **Simple napkin math:** A 1,000-bed tertiary hospital comes out to roughly **INR 6.30 per bed per day** — transparent enough for a CFO to check on the back of a napkin in five seconds.

Heavy variable infrastructure is priced cleanly at actual usage so software stays fair: **Encrypted Cloud PACS storage** is billed per TB (`INR 2,500/TB/mo` with mTLS + per-hospital CMEK, or run bulk storage on an On-Prem PACS RAID-Z2 appliance), **Opt-in Hardened Stalwart Mail** (v0.15.5, DMARC `p=reject`, zero-PHI portal links) is `INR 1,500/mo` hosted or `INR 0` self-hosted, and SMS/WhatsApp/AI use a prepaid wallet or your own provider key.

---

## Brick-level control with "Set up later" catalogs

Every MedBrains module is an independent brick. When you toggle a brick on in Control Plane, an expandable **Configure & Catalog** panel opens right beneath it with safe clinical defaults already filled in.

For data-heavy bricks — **Pharmacy** (WHO INN + Schedule H/H1/NDPS formulary), **Diagnostic Lab** (LOINC test master), **Billing** (service tariffs & TPA cards), **Radiology**, **Registration**, and **IPD** — you pick one of three zero-friction options:

1. **Starter Catalog (Recommended):** Launch immediately with MedBrains's vetted starter masters.
2. **Upload CSV:** Bring your hospital's existing drug stock, lab rate card, or tariffs during onboarding.
3. **Set Up Later:** Skip catalog entry on Day 1 and let Control Plane add a clean checklist reminder inside the app.

---

## Five deployment paths, one cart & CFO approvals

From the exact same Control Plane, your team can deploy however your hospital policy requires:

- **Shared Rust Cloud** — live in 60 seconds with a 14-day free trial (`INR 0` due today).
- **AWS Marketplace** — 1-click AMI or EKS Helm charts, unified AWS billing, EDP drawdown, and Private Offers.
- **MedBrains OS** — hardened A/B-signed Linux image for bring-your-own bare metal servers.
- **Turnkey MedBrains Hardware Appliances** — TPM 2.0 sealed Edge Boxes, Standalone Pharmacy & Lab appliances, Core Servers (250–2,000 beds), Mega-Campus HA Racks (2,000–10,000 beds), On-Prem PACS RAID-Z2 appliances, and Clinical Handhelds.
- **Encrypted Cloud PACS** — TLS 1.3 + mTLS/WireGuard ingress, per-hospital CMEK envelope encryption, zero public buckets, and expiring OHIF viewer links.

Every on-prem server and hardware appliance activates 100% offline using our dual-signature post-quantum **`.mblease v2`** file (**Ed25519 + FIPS 204 ML-DSA-65**) bound to the server's TPM 2.0 SHA-384 hardware fingerprint.

If your hospital needs internal sign-off, Control Plane includes a **3-Stage Approval Workflow**: prepare your software and hardware cart, send a 1-click approval link to your CFO or Medical Director, and move straight into provisioning — with our **AI Setup Helper** and real MedBrains onboarding specialists available right beside every step.

Ready to try it? Start at **[control.medbrains.in](https://control.medbrains.in/)** or jump straight into the live demo at **[app.medbrains.in/login](https://app.medbrains.in/login)** (`DEFAULT` / `admin` / `medbrains123`).
