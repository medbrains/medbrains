---
date: 2026-12-03
title: The encounter menu's prescription prints in the framed layout, not as a field dump
status: decided
area: print
---

## What

Failure that could recur (hospital 2 verification, B3): after "Sign & save" the composer empties,
so a doctor prints from the encounter menu, `printDocument("opd-prescription" | "prescription")`.
Neither key had a curated layout, so both printed the generic dump: raw `<p>` tags, the timing
JSON, the signature image as base64 text, "hospital_logo_url —". Both now render through
`prescription-page.ts` in the framed layout. Advice is plain text, instructions are in words, and
medicines are a table that never splits a row. Schedule X / H1 / NDPS lines are flagged. The
signer prints in words with the verify QR. The letterhead comes from `/print-data/hospital-branding`
and the Branding emblem, both readable by every role. A letterhead read that fails prints
"Hospital" rather than holding back the clinical content.

## Why

A paper prescription must carry the hospital, the patient on every page, and its signer in words.

## Rejected

- Generic-sheet tweaks (stripping tags in `renderFields`). Every other document would
change with it, and the prescription would still have no table or letterhead.
