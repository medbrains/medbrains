---
title: "AI in hospitals needs rules, not just models: why MedBrains is built as an OS"
description: "Why healthcare AI is a trust problem, why Indian rules belong in the code, and how MedBrains routes every AI call through one checked gateway."
summary: "AI in hospitals is a trust problem before it is an intelligence problem. MedBrains puts India's rules into the system itself and routes every AI call through one kernel gateway: permission, consent, redaction, the hospital's own model first, a budget, and an audit trail. AI drafts, a clinician decides. AI is off until a hospital switches it on."
date: 2026-12-01
category: technology
seoTitle: "AI, regulation and the hospital OS | MedBrains Blog"
featured: false
tags: ["AI", "Regulation", "DPDP", "ABDM", "Hospital IT", "Open source", "Privacy"]
sources:
  - title: "Ministry of Electronics and Information Technology. The Digital Personal Data Protection Act, 2023"
    url: "https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf"
  - title: "National Health Authority. Ayushman Bharat Digital Mission"
    url: "https://abdm.gov.in/"
faq:
  - q: "Does MedBrains send patient data to an AI company?"
    a: "Not by default. AI is off until a hospital switches it on, and then it runs on the hospital's own machine first. A cloud model is used only if the hospital chooses one, and for real patients only a host in India."
  - q: "Can the AI change a patient's record?"
    a: "No. Every AI answer is a draft. It becomes part of the record only when a clinician accepts it, and no AI can change who is allowed to see a record."
  - q: "Is MedBrains ABDM certified?"
    a: "Not yet. MedBrains is built to ABDM standards; certification is a separate step we have not completed."
cover:
  src: ./images/ai-regulation-and-the-hospital-os.png
  alt: "Miniature clay diorama of a glowing lavender AI cloud crossing a teal hospital bridge through a sieve, a consent gate and a wax seal stamp before reaching a doctor as one calm card"
---

Everyone is talking about AI doctors: scribes that write the note while you talk, assistants that summarise a patient's history, agents that book, triage and bill. The models get better every month.

But walk into a small hospital and ask a simple question: *where does the patient's data go when the AI reads it?* Often nobody knows. And when the AI is wrong, nobody can say who checked it.

That is the real problem with AI in healthcare. Not intelligence. **Trust.**

## Healthcare is a regulated place, and it should be

In India, software that touches patients sits inside a web of rules:

- **The Digital Personal Data Protection Act, 2023:** patients are told how their data is used, consent is specific, and withdrawing it is easy.
- **Aadhaar:** a patient cannot be made to give Aadhaar to be treated, and the number must be protected.
- **ABDM:** health records move between hospitals only with the patient's consent.
- **Drug law:** narcotics need a register entry before they leave the pharmacy, and some drug schedules need extra records.
- **NABH:** every patient identified correctly, every action traceable.

Most software treats these as a checklist for the auditor. We think they belong **in the code**, enforced every time, not remembered on a good day.

## AI makes this harder

Adding AI to a hospital system tests every one of those rules at once:

- **Privacy.** A model reading a chart must not quietly send it out of the country, or to a company the hospital never agreed to.
- **Safety.** An AI that suggests a dose or a diagnosis can be confidently wrong. A person must always decide.
- **Access.** An AI must never be the thing that decides who sees a record.
- **Cost.** Cloud AI bills by the word. A hospital should not get a surprise invoice.

You cannot solve these one feature at a time. You need one place where every AI call is checked.

## Why an operating system

MedBrains is built as a **hospital operating system**. Departments are modules we call *bricks*: registration, outpatient care, pharmacy, lab, billing. A hospital switches on only what it needs. Underneath them sits a small **kernel**, the shared core every brick goes through for the things that must never be done differently twice:

- **Permissions with three answers:** yes, no, or *unknown*. If the system cannot be sure, it says so, instead of pretending a record does not exist.
- **Audit:** every access is recorded in a hash-chained log.
- **Rules in code:** no narcotic is dispensed without its register entry, and records are shared only with consent.

**AI goes through the kernel too.** We call it the AI gateway: one door for every AI call. Before any model sees anything, it checks:

1. May this person use AI here, for this patient?
2. Is there a valid basis or consent if the data would leave the building?
3. Redaction: names, phone numbers and identity numbers are removed before text reaches a model.
4. Route: the hospital's **own model first**. A cloud model only if the hospital chooses one, and for real patients only a host in India.
5. Budget: a meter and a hard cap. When it runs out, staff carry on by hand. Care is never blocked.
6. Audit: who asked, what for, which model. Never the patient's data in the logs.

Every AI answer is a **draft**. It enters the record only when a clinician accepts it. No AI can change who is allowed to see what.

The defaults follow the same thinking. **With nothing set up, AI is off.** When a hospital switches it on, it runs **on the hospital's own machine first**, and dictation audio stays there by default. Privacy should not depend on someone remembering to tick a box.

## Why open source

MedBrains is open source under the GNU AGPL-3.0 licence:

- **No lock-in.** The hospital owns its system and its data.
- **No black box.** Anyone, including auditors and regulators, can read exactly how patient data is protected.
- **It runs where hospitals are,** including on a hospital's own machine in a town where the internet drops several times a day.

## Where we are, honestly

We are early. Our first hospital went live in November with registration and outpatient care, and it is already teaching us things no plan could. The AI features are built and guarded, but switched off by default while we finish the gateway and test models on real hardware. MedBrains is built to ABDM standards, and not yet certified.

We are not trying to build the flashiest AI. We are building a system a hospital can trust with its patients: **AI that follows the rules because the system will not let it do otherwise.**

If you run a hospital, build health software or care about how AI enters medicine, read the code, try it and tell us what we got wrong: [github.com/medbrains/medbrains](https://github.com/medbrains/medbrains).
