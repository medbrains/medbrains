---
date: 2026-12-03
title: The visit summary prints the visit's date and the signed SOAP note under the real letterhead
status: decided
area: print
---

## What

Hospital 2 go-live gap 3. The OPD visit summary printed today's date and no doctor. Its
"Assessment" came from the old `consultations.history` column. The letterhead read "Hospital" for
anyone without `admin.settings.read`, which includes every doctor. Now it prints:

- the visit's `encounter_date`;
- the latest **signed** consultation note (subjective, objective, assessment, plan). Its author is
  the doctor, and its signer, registration and time print in words ("Signed in MedBrains by …").
  With no signed note the summary says so and prints "Not signed. Draft: not for legal or
  clinical use." Draft and withheld notes never print;
- the shared `PrintLetterhead`, readable by every role (`dashboard.view`, `branding.view`). No
  permission is created or widened. The encounter page no longer reads the admin-only general
  settings at all;
- the newest vitals set by `recorded_at` (it printed the oldest), SOAP text as words (the editor's
  HTML printed as tags), and the app's own stylesheets in the print popup (the hand-written popup
  CSS never matched the hashed module classes, so the summary printed unstyled).

## Why

A summary handed to a patient is a clinical record: it must carry the visit it describes, who
signed it, and the signed content, not a draft or a superseded column.

## Rejected

- Exposing `admin.settings.read` fields to doctors, or a new permission: the hospital-branding print
  read already serves the public letterhead to every role.
