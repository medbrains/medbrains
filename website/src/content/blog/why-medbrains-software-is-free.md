---
title: "Why MedBrains is open-source (AGPL-3.0), zero-services, and priced per bed"
description: "How we moved from free-core AMC services to a pure software product: inspectable GNU AGPL-3.0 code, simple per-bed pricing, and zero per-user seat fees."
summary: "MedBrains publishes its core hospital software under GNU AGPL-3.0 and sells transparent per-bed product plans — with zero per-user seat tax, zero agency services, and zero vendor lock-in."
date: 2026-10-25
category: hospital-leadership
seoTitle: "Open-Source AGPL-3.0 & Per-Bed Pricing | MedBrains"
featured: false
tags: ["Pricing", "HIMS", "Hospital IT", "Implementation", "AMC", "Charitable hospitals"]
sources:
  - title: "Bahmni. Frequently asked questions: cost of the software and of implementation"
    url: "https://www.bahmni.org/faq"
  - title: "National Informatics Centre. e-Hospital: about the service for government hospitals"
    url: "https://ehospital.nic.in/ehospitalsso/aboutus"
  - title: "Ministry of Electronics and Information Technology. The Digital Personal Data Protection Act, 2023"
    url: "https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf"
faq:
  - q: "Is MedBrains open source?"
    a: "Yes. Every core clinical release is public under GNU AGPL-3.0 on GitHub with zero per-user seat fees. See /pricing for our self-serve Clinic (₹499–₹2,499/mo), Self-Hosted Hospital (₹99/bed/mo), and Managed Cloud (₹8,000 + ₹220/bed/mo) product plans."
  - q: "Does MedBrains sell custom development or AMC services?"
    a: "No. We operate as a pure software product company. Every hospital starts self-serve on control.medbrains.in; optional local on-site setup is delivered independently by Certified Regional Partners."
  - q: "What if a hospital leaves Managed Cloud?"
    a: "Your data stays yours. We give 30 days' notice and a full PostgreSQL + FHIR R4 export so you can move to your own hospital server with zero vendor lock-in."
---

> **December 2026 Commercial Update:** This post originally explained our Oct 2026 free-core + services/AMC experiment. We have since standardized on a **pure-product, zero-services model**: GNU AGPL-3.0 open-source code, transparent per-bed plans on our [pricing page](/pricing) (Clinics from ₹499/mo, Self-Hosted ₹99/bed/mo, Managed Cloud ₹8,000 + ₹220/bed/mo), and optional local setup handled independently by [Certified Regional Partners](/partners). The original architectural principles below — zero per-user seat taxes, one shared release, and zero pharma/data-sale money — remain unchanged.

Most hospital software is sold the way office software is: a licence or a
monthly subscription, often counted per user or per module. We decided not to
do that. **The MedBrains software, and every update to it, is free for every
hospital and clinic.** There is no subscription and no charge per login.

What we charge for is the work that decides whether a hospital system actually
succeeds: setting it up, shaping it to the hospital, and keeping it running.
This post explains the choice, what it changes for a hospital, and what it
costs us.

## What is free, and what is not

Free, for everyone:

- every module, from registration and OPD to IPD, lab, radiology, pharmacy, OT
  and GST billing with cashless claims;
- every update, for as long as the hospital runs MedBrains;
- the staff and patient apps, TV token boards and the kiosk;
- the clinical AI assistant, within fair use;
- every patient-safety rule, and a full export of the hospital's data whenever
  it asks.

What we charge for, each quoted in writing before the hospital commits:

- **Implementation**, once: departments, tariffs and forms configured, patients
  and masters brought across, every team trained on its own screens, and a named
  go-live lead.
- **Customisation**, per requirement: a report, form, integration or workflow
  only that hospital needs.
- **AMC**, yearly: help desk, bug fixes, monitoring, checked backups, small
  configuration changes, and hosting in AWS Mumbai if we run the system for them.

The full list is on our [pricing page](/pricing), and the terms behind it are in
our [commercial terms](/terms).

## Why we chose this

### A licence is not what makes a hospital system work

Hospitals rarely fail with software because they could not buy it. They fail
because it was set up for someone else's workflow, the night staff were never
trained, the old data never came across, or nobody answered the phone in the
second month. In our experience, the go-live, the training and the
support afterwards decide the outcome far more than the licence does.

So we put our price on that work. When we charge for implementation, we are paid
for the part that decides the outcome, and the hospital can see exactly what it
is buying.

### No meter on logins

Per-user pricing quietly teaches a hospital to ration accounts. Staff share a
login, the audit trail records the wrong person, and a safety check that relies
on knowing who is acting becomes meaningless. With no charge per user, every
nurse, technician and clerk can have their own account, which is what patient
safety and NABH both expect.

### One version for every hospital

Because updates are free, no hospital stays on an old version to save money. A
safety fix or a regulatory change reaches the small nursing home on the same day
it reaches the large hospital. For us it also means maintaining one product,
not a ladder of editions.

### Free is not new in health IT

This is not an untested idea. Bahmni, an open-source hospital system, is free
software, and hospitals pay partners for implementation and support. The
government's e-Hospital service is offered to public hospitals without a licence
fee. We follow the same principle, with one team responsible for the software,
the implementation and the support.

## What we achieve with it

- **More hospitals on a proper record.** A smaller hospital or a trust hospital
  can start without a licence budget, paying for the work its go-live needs.
- **Our income follows the hospital's success.** AMC renews only if the hospital
  is well served, so our incentive is to keep the system running well, not to
  sell more licences.
- **Clear prices for clear work.** Each quote lists what we will do, item by
  item. There are no modules held back to sell later.
- **Charitable, trust and government hospitals** get implementation at cost.

## What we will not do

A free product has to be paid for somehow, and the usual ways are the ones we
rule out. No money from pharmaceutical companies or advertisers reaches the
product. We never sell clinical data: under the Digital Personal Data
Protection Act we act as a processor for the hospital's patient data, working
only on the hospital's instructions. And every patient-safety feature stays free
for everyone. Safety is never an upgrade.

## The trade-offs we accept

This model has costs for us, and we would rather say so. Our income comes in
lumps, at each go-live, instead of a steady monthly subscription. And our growth
is limited by how many implementations our team can do well, so we take on
hospitals at the pace we can serve them properly rather than as fast as we can
sign them.

## If you want to help

Some hospitals have asked how they can support MedBrains. It is entirely
optional: lend your IT team to test new releases, build or review a feature with
us, share what your teams need, introduce another hospital, or [sponsor a feature](/sponsors)
that every hospital then gets. None of it changes your support, which comes
through AMC. IT companies that want to install and support MedBrains for
hospitals near them can join the [partner programme](/partners).

If you would like to see how MedBrains would run in your hospital, [ask for a
free assessment and a written quote](/pricing#quote).
