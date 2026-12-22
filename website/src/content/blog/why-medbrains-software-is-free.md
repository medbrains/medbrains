---
title: "Why MedBrains is open-source (AGPL-3.0), zero-services, and priced per bed"
description: "Why we moved away from consulting and AMC services to a pure software product: inspectable AGPL-3.0 code, simple per-bed pricing, and zero per-user seat fees."
summary: "MedBrains publishes its core hospital software under GNU AGPL-3.0 and sells transparent per-bed product plans — with zero per-user seat tax, zero custom consulting, and zero vendor lock-in."
date: 2026-10-25
updatedDate: 2026-12-22
category: hospital-leadership
seoTitle: "Open-Source AGPL-3.0 & Per-Bed Pricing | MedBrains"
featured: false
tags: ["Pricing", "HIMS", "Hospital IT", "Open Source", "AGPL-3.0", "Per-Bed Pricing"]
sources:
  - title: "Bahmni. Frequently asked questions: cost of the software and of implementation"
    url: "https://www.bahmni.org/faq"
  - title: "Ministry of Electronics and Information Technology. The Digital Personal Data Protection Act, 2023"
    url: "https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf"
faq:
  - q: "Is MedBrains open source?"
    a: "Yes. Every core clinical release is public under GNU AGPL-3.0 on GitHub so hospital IT teams and auditors can inspect safety rules, audit logs, and database RLS directly."
  - q: "How does MedBrains price its software?"
    a: "Simple per-bed product pricing with zero per-user seat fees: Clinics from ₹499–₹2,499/mo, Self-Hosted Hospital Support at ₹99/bed/mo (min ₹2,500/mo), and Managed Cloud at ₹8,000 + ₹220/bed/mo. See /pricing for the full ladder."
  - q: "Does MedBrains sell custom development or AMC services?"
    a: "No. We are a pure software product company. Every hospital starts self-serve on control.medbrains.in, and hospitals that want local on-site setup or hardware cabling work directly with independent Certified Regional Partners."
---

> **December 2026 Commercial Update:** We originally tested a free-core + services/AMC model. In practice, services-led health IT traps engineering teams inside bespoke hospital forks and slows down product quality for everyone. We now operate strictly as a **pure-product, open-core (GNU AGPL-3.0) hospital software company** with transparent per-bed pricing and **zero in-house consulting or AMC services**.

Most hospital software in India fails hospitals in one of two ways: either opaque per-user seat taxes force nurses to share logins, or custom services agencies trap the hospital on a forked build that breaks on every regulatory update.

We chose a cleaner split: **inspectable GNU AGPL-3.0 code, simple per-bed product subscriptions, and zero per-user seat taxes.**

## What every hospital gets in the product

Every plan on [medbrains.in/pricing](/pricing) includes:

- **Every clinical brick:** Registration, OPD, IPD, Nursing, Lab, Radiology, Pharmacy (FEFO + NDPS/Schedule H1/X locks), OT, Emergency, GST billing, and cashless claims.
- **Unlimited staff logins on hospital plans:** Every doctor, nurse, pharmacist, and clerk gets their own audited account — never rationed by seat fees.
- **One tested release:** Signed updates, native iOS/Android/TV apps, and built-in starter catalogs (WHO INN & LOINC) so clinics and hospitals can launch self-serve in minutes.
- **Full data ownership:** PostgreSQL 17 + FHIR R4 export whenever you ask. Zero vendor lock-in.

## Why we do not sell services or custom forks

1. **Product engineering beats agency hours:** Every hour spent maintaining a one-off hospital fork is an hour not spent making the core Rust engine faster, safer, and cleaner for every hospital.
2. **Local partners serve hospitals better on site:** If a hospital wants hands-on staff training, legacy MocDoc/Suvarna data migration, or physical LAN and thermal-printer wiring, independent [Certified Regional Partners](/partners) (NABH consultants, lab distributors, and local IT VARs) deliver that work locally and keep **100% of their setup fees**.
3. **Predictable economics for both sides:** Transparent recurring product pricing (`₹99/bed/mo` Self-Hosted Support, `₹8,000 + ₹220/bed/mo` Managed Cloud, or `₹499–₹2,499/mo` Clinics) funds continuous security updates, ABDM/NHCX/DPDP compliance, and 24×7 infrastructure without pharma sponsorships or data sales.

## What we will never do

- **Zero pharma or ad money** touches clinical screens or prescribing.
- **Zero data sales:** Under the Digital Personal Data Protection Act, 2023, the hospital is the Data Fiduciary and MedBrains acts strictly as a Data Processor.
- **Zero safety paywalls:** Allergy checks, NEWS2 alerts, Schedule H1/X & NDPS locks, and hash-chained audit logs are included in every plan.

Configure your bed count and launch a 14-day self-serve evaluation at [control.medbrains.in](https://control.medbrains.in/), or compare every tier on our [pricing page](/pricing).
