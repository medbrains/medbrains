---
date: 2026-12-02
title: The patient record opens with a safety strip, and each card fails on its own
status: decided
area: patients
---

## What

Slice 2a of the patient-screens redesign (web only). Under the patient header, above every tab:
allergies by name with severity and reaction, "No known allergies", or the amber "Allergy status
not asked" (decision 9 of `2026-12-02-patient-screens-redesign.md`); deceased; MLC with its
number; each pending consent by type; dues (Collect chip, else the balance through
`billing.amount`). It reads the patient context the page already fetches: no new request. A
failed read says so with a retry, never an empty strip. Each strip part and each Overview
consent/acquisition card has its own error boundary, and the page no longer crashes on a
malformed context or admissions answer. The header's MLC, Deceased and "1 drug allergy" chips
go. Slice 2b (breadcrumb "Name · UHID", Overview allergy card removal) and the duplicate-check
change follow in their own PRs, to stay within the size limit.

## Why

IPSG-3 / NABH medication safety: a severe allergy shown as a count is missed, and one malformed
card replacing the whole record with the app-wide error screen hid every allergy with it.

## Rejected

- A second allergies fetch for the strip: the context already carries them (authz rule 9).
- "No dues" on every record: noise; a failed dues read still says so.
