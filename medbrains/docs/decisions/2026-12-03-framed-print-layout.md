---
date: 2026-12-03
title: Clinical web prints share one framed A4 layout with the patient on every page
status: decided
area: print
---

## What

`lib/print/print-layout.ts` frames a clinical document printed from the browser:

- A4 (or A5) `@page`.
- The letterhead on page 1.
- A running header on **every** page: hospital, title, patient name, UHID, age/sex (two
  identifiers, IPSG 1). It is a `<thead>`, which the browser repeats.
- "Page X of Y · printed <local time, zone named>" in an `@page` margin box.
- Break rules: table rows, images and a heading with its first lines never split; table headers
  repeat; widows/orphans ≥ 2. The closing block (advice and signature) stays together, so a
  signature never starts a page alone.

The signature block HTML moves from `printDocument.ts` to `signature-html.ts`, so curated layouts
and the generic sheet print the same "Signed in MedBrains by …" block. The prescription from the
encounter menu is the first layout to use it (next PR); the visit summary follows.

## Why

Owner, for the hospital 2 go-live: "alignments and pagination, intelligent printing". A page 2 with
no patient name is a page that can be filed in the wrong chart.

## Rejected

- JS pagination (measuring and splitting pages): the browser's print engine already paginates; CSS
  break rules are smaller and match what the printer does.
