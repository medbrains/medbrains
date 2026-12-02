---
date: 2026-12-02
title: Repeat last prescription skips controlled drugs; Pick may still add them
status: decided
area: opd
---

## What

On the OPD "Repeat last prescription" card, **Repeat all** no longer copies a line whose drug is
controlled: NDPS (narcotic or psychotropic), Schedule X or Schedule H1. Each such line shows as
held, with the reason in words, for example "Morphine 10 mg: not repeated. Controlled drug
(NDPS): prescribe it fresh." **Pick** still lists them; ticked, they go on the pad like any line
and carry the marker "Controlled drug (NDPS) · fresh prescription" so the choice is deliberate.
The safety panel's "Schedule & controlled" row, the no-refill rule and the server checks at sign
and save apply unchanged.

Controlled means what the safety panel already meant: the catalogue's `is_controlled`, or a
`drug_schedule` of NDPS, X or H1 (`rxControlled.ts`, now shared by the safety panel, the refill
rule and the repeat card). A line with no known schedule is not treated as controlled; nothing
is guessed. Web only; no API change.

## Why

Indian rules expect a deliberate, fresh prescription for these drugs: Schedule X needs a
duplicate record, NDPS drugs a register entry, Schedule H1 a written prescription and register.
A one-click copy of last visit's morphine is exactly the habit those rules exist to stop.

## Rejected

- **Blocking controlled lines from repeat entirely**: a patient on long-term palliative morphine
  needs it again; the doctor must be able to add it, just not by accident.
- **Copying them and relying on the safety panel's warning**: a warning after the fact is easy
  to click past; leaving them off makes the default safe.
- **Inferring a schedule from the drug name when the catalogue has none**: invented data in a
  regulatory decision; unknown stays unknown.
