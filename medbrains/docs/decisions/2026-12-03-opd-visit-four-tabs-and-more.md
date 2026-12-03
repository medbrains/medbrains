---
date: 2026-12-03
title: On large screens the OPD visit has four tabs and More, not one scroll
status: decided
area: opd
---
## What

The owner reversed decision 1 of `2026-12-02-opd-redesign.md` ("one scroll replaces the 17-tab
rail") for large screens on 2026-12-03: "revamp the screen, this is our opportunity". The visit
shows four full-word tabs in the order a consultation runs (Consultation, Diagnoses, Prescriptions,
Orders) and a fifth, More, holding every other section (Vitals, History, Review of systems, Physical
exam, Follow-up, Procedures, Referrals, Certificates, Specialty, Charts, Timeline, Reminders,
Consents, Pre-authorisation, Docket, Feedback). Nothing is removed. The summary strip stays above
every tab.

- A tab mounts the first time it is opened and then stays mounted, so switching tabs shows no
  spinner and never drops what was typed.
- A tab is hidden when the user lacks its permission or the hospital has its brick off (Orders
  needs the lab brick).
- A tab that crashes says so inside its own tab; the strip and the other tabs stay.
- Each section keeps its hash value, so links such as `#vitals` and `#prescriptions` still land.

## Why

One long scroll puts the note, the diagnoses and the prescription in one column the doctor has to
hunt along, and each section loads at once. Four tabs keep each piece of work one keystroke away and
the safety strip fixed above all of them. The 16 rarely used sections still cost one extra click.

## Rejected

- One scroll for every screen size (decision 1 of 2026-12-02): reversed by the owner for large
  screens.
- Keeping the 17-tab left rail: it took 240 px of width and two lines of grouping labels for
  sections a routine visit never opens.
- A drop-down menu for More: the sections are tabs a keyboard user moves through with the arrow
  keys; a menu would close on every choice.
- Singular labels ("Diagnosis", "Prescription"): the plural names were kept because the tab holds a
  list, and about ten journeys already name them.
