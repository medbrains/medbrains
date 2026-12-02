---
date: 2026-12-02
title: The OPD visit and the app shell are redesigned in slices; eight owner decisions
status: decided
area: opd
---
## What

The owner approved the OPD and app-shell redesign plan (research folder,
`ui-plans/opd-redesign-plan.md`) on 2026-12-02 and accepted every recommendation. It ships in
slices of at most 400 lines. Slice 1 (MB-215) puts a summary strip above every tab of the visit:
allergies with severity, this visit's out-of-range vitals (arrow and words), recent diagnoses and
current medicines, each failing on its own with "Couldn't load …" and Retry. The patient banner
shows "Patient alerts couldn't load" instead of rendering nothing.

1. **One scroll replaces the 17-tab rail**; reference tabs move to a "More" list.
2. **A doctor lands on My patients**, with a per-user "Start on" override.
3. **The clock and BMJ ticker leave the header**; news shows on the launcher only.
4. **The front desk sees the queue's allergy flag as a flag only**; details stay clinical-only,
   by the field's data class.
5. **After Finish, the next patient is prompted, not opened.**
6. **Dictation shows only where the hospital has switched AI on**, as well as by permission.
7. **Repeat prescription from any doctor's last OPD prescription**, labelled who and when; every
   copied line re-runs the allergy, interaction and dose checks.
8. **A doctor at the live hospital tries slices 1 to 3** before the queue redesign (slice 4).

## Why

A doctor sees 60 to 100 patients a morning and asks: who is next, why are they here, is anything
dangerous, what did I give last time. Abnormal vitals showed only on the Vitals tab, and the
allergy chips vanished when the banner's read failed, which reads as "no allergies" (rule 6).
Decisions 1, 2, 5 and 7 cut a repeat visit from about nine actions to three; 3 keeps the safety
header for safety and work; 4 lets the desk warn without clinical detail; 6 keeps AI off by default.

## Rejected

- Opening the next patient automatically: it surprises a doctor who stepped out.
- Repeating only the same doctor's prescriptions: follow-ups are often seen by a colleague.
- Hiding the allergy flag from the desk: a hidden flag reads as "no allergy".
- Strip diagnoses from the patient diagnosis list: the record summary withholds mental-health
  diagnoses per role (MHCA s.23), the list does not. Its medicines are active and unexpired.
- Strip allergies from the record summary: it needs `opd.diagnoses.list`, so a nurse would lose
  them; the allergy list needs only `patients.view`.
