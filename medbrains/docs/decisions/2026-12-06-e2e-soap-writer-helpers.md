---
date: 2026-12-06
title: E2E journeys reach note sections through one helper that knows the SOAP tabs
status: decided
area: clinical-notes
---

## What

Failure record. #6520 put the note sections in tabs on screens 1200 px or wider, headed them in
full ("Plan (treatment, advice, follow-up)") and renamed Sign to **Sign note**. Eleven journey specs
still looked for a textbox named "Plan" and a button named "Sign", and the daily run of 6 December
found the case-sheet journeys failing: OPD, ER, IPD and home visit. Every E2E project runs at
1280 px, so the tabs are always there, and only the front tab's editor can be clicked or read.

The specs now go through `e2e/journeys/support/soap.ts`: `writeNoteSection` brings the section's
tab forward and types into it, and `noteSection` finds the editor under either heading. This change
moves the five journeys that failed; the other six (structured sections, unsigned notes,
countersign, one consultation, AI dictation, AI draft) follow in a second change, so that each stays
under ten files.

## Why

The heading and the tabs are the writer's to change again. When they live in one helper, the next
change touches one file, not eleven.

## Rejected

- Running the specs at a viewport under 1200 px so the sections stack: the journeys would no longer
  test the layout doctors use on a desktop.
- Matching the exact full heading in each spec: that is the same copy in eleven places again.
