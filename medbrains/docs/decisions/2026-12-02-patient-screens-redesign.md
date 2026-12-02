---
date: 2026-12-02
title: Patient screens redesign: nine owner decisions, and slice 1 (tell same-name patients apart)
status: decided
area: patients
---
## What

The owner accepted every recommendation of the patient-screens redesign plan (directory, register,
duplicate check, record, edit). The nine decisions:

1. **Department is required only when "Send to OPD queue" is ticked.** Registering without queueing
   needs no department.
2. **Quick registration minimum:** name, sex, age or date of birth, phone or "no phone", and the
   DPDP privacy notice (purpose + language, never pre-ticked).
3. **Modal only.** ENGINEERING.md wins over UI_GUIDELINES.md: the share and ABHA drawers become
   Modals.
4. **Patient photo is off by default**, switched on per hospital, and capturing one needs a new
   permission `patients.photo.capture` (later slice; defined in Rust first).
5. **Shared phone:** a clerk with `patients.find` sees only the name, age and sex of the other
   people on that phone, and the lookup is logged.
6. **The basic column set, with age, is the default everywhere.** Full columns are opt-in per
   hospital.
7. **The name-script default is a per-hospital setting** (Tamil Nadu: Tamil), not Devanagari for
   everyone.
8. **The record's 17 tabs become 5** (Summary, Timeline, Clinical, Documents & consent, Billing);
   Merge, Group identity, Access log and Camps move to a "Record admin" menu with their gates.
9. **"Allergy status not asked" shows amber** in the record's safety strip.

Slice 1 (this PR, web only): the duplicate-check table, the hospital-wide lookup and the patient
list show age and sex over the date of birth; the duplicate table keeps the band and the reasons
each record matched. Age and sex follow the name in both column sets (the sex-only column goes).
The "Permissioned fields" and "Paced search" badges are deleted. UHIDs are mono and never wrap;
the amount owed is never clipped. Age is worked out from the date of birth, so both follow the
`patients.date_of_birth` field class: masked or hidden shows sex only.

Not yet: making `basic` the server's default for `patient_list_columns` (decision 6) is a one-line
Rust change in `search_settings.rs`, left for a slice that builds Rust; this slice puts age in the
full set so every hospital sees it now.

## Why

IPSG-1: two "Lakshmi Devi" on one family phone looked identical in the duplicate table (UHID,
name, phone), so the desk either made a second UHID or picked the wrong woman. The server already
returned date of birth and sex; the screen did not show them. Developer words on a clerk's screen
spend attention and explain nothing.

## Rejected

- A separate date-of-birth column in the list: it costs a column the desk needs for dues and
  actions; the date sits under the age in the same cell.
- Hiding the whole age/sex column when the date of birth is restricted: sex is not a restricted
  field and still helps tell people apart.
- Reusing `patients.update` for photo capture: it would silently grant capture to every editor.
- Keeping drawers for "alongside" work: two overlay patterns for one rule.
