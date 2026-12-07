---
title: "Patients who open-source their own medical data, and what hospital software should learn from them"
description: "Some cancer patients now publish their own records and genome openly. What that means for medicine, why consent is the line, and what MedBrains will do."
summary: "A few patients now publish their own medical records, scans and even raw genome sequencing under open licences, so anyone can learn from their case. The difference between this and a company selling health data is who decides: the patient. MedBrains will only ever use openly licensed data its owner chose to publish, with credit, and is exploring a way for patients to donate their own record by choice."
date: 2026-12-06
category: technology
seoTitle: "Open-source patient data and consent | MedBrains Blog"
featured: false
tags: ["Open data", "Consent", "Cancer", "Genomics", "Privacy", "DPDP", "Open source"]
sources:
  - title: "Alexander Young. Open Cancer Data (release 1.77.13, 4 December 2026)"
    url: "https://youngcrc.com/"
  - title: "Kamil Slowikowski. Truly open genomic data"
    url: "https://slowkow.com/notes/open-genomics/"
  - title: "Creative Commons. Attribution 4.0 International (CC BY 4.0)"
    url: "https://creativecommons.org/licenses/by/4.0/"
  - title: "Ministry of Electronics and Information Technology. The Digital Personal Data Protection Act, 2023"
    url: "https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf"
faq:
  - q: "Does MedBrains use hospital patients' data to train AI?"
    a: "No. Patient data in a hospital's MedBrains belongs to that hospital and its patients. We only use data that its owner published openly under a licence that allows reuse, and we credit them."
  - q: "Can a patient share their own record from MedBrains?"
    a: "Not yet. We are exploring an optional, consent-first way for a patient to donate their own de-identified record. Nothing would ever be shared without the patient choosing it."
  - q: "Is de-identified data anonymous?"
    a: "Not always. A genome identifies the person it came from, and rare conditions can too. Anyone donating data should be told that plainly."
cover:
  src: ./images/patients-who-open-source-their-own-medical-data.png
  alt: "Miniature clay diorama of a woman opening a teal keepsake box as paper cranes and DNA ribbons float toward distant research domes, with a smaller private porcelain box kept latched beside her"
---

Medical data is usually locked away. It sits in hospital systems, shared only with the patient's doctors, and for good reason.

But a small number of patients have started doing something new. They publish their own medical data, openly, for anyone to learn from.

## A patient who published everything

Alexander Young is a statistical geneticist who has metastatic rectal cancer. He has published his case openly at [youngcrc.com](https://youngcrc.com/): his clinical timeline, lab results, scan and pathology reports, treatment records, and even his raw genome sequencing. The curated tables and text are under CC BY 4.0, which means anyone may reuse them with credit. He states plainly that his genetic data can identify him, and he publishes it under his own name.

He is not alone. Researchers keep lists of "truly open" genomic data: data from real people, downloadable by anyone, with no usage restrictions and with the donor's consent. Kamil Slowikowski's survey of these is a good place to start. There are still only a handful.

## Why this matters

Medicine learns from cases. Most of what doctors know comes from patients whose data was studied, usually inside closed research projects, with access controlled and slow.

An open case is different. Any student, researcher or software developer, anywhere, can study a complete real-world cancer journey: how the tumour markers moved, when the scans changed, what treatment followed. Rare patterns become visible, such as a cancer progressing on scans while a common blood marker stays normal.

For people building health software, open cases are also the most honest test data there is. Made-up patients are tidy. Real records are not: dates conflict, doses change, and tests are repeated.

## Consent is the whole difference

Health data is valuable, and there are companies that collect it from hospitals and sell it. Patients rarely know.

What these patients are doing is the opposite. The person whose data it is decides to publish it, chooses the licence, and puts their name to it. **The difference is not the data. It is who decides.**

India's Digital Personal Data Protection Act points the same way: personal data is used for the purpose the person agreed to, and they can withdraw that consent.

## What MedBrains will and won't do

MedBrains is hospital software, so we hold ourselves to a simple rule.

- **We never use a hospital's patient data for anything but that hospital's care.** It is not ours, and it is not used to train models.
- **We only use openly licensed data its owner chose to publish,** and we credit them. For example, we use the CC BY parts of an open cancer case to test how MedBrains handles a real oncology journey. For anything that trains or tests an AI model, we remove the person's name and direct identifiers, and we never try to link the data to anything else.
- **We are exploring a way for patients to donate their own record,** by choice. A patient could see exactly what would be shared, de-identify it, publish it under an open licence, and withdraw it later. Nothing would happen unless the patient chose it, and never because a hospital did.

## Thank you

Publishing your own medical history is an act of generosity. It costs privacy, and the benefit goes to strangers. The patients doing it are building something medicine has rarely had: real cases anyone can learn from.

We are grateful, and we will treat what they share with the care it deserves.
