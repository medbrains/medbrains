---
date: 2026-12-03
title: Each hospital chooses the script patient registration starts on for a name in its own script
status: decided
area: patients
---

## What

Hospital 2 go-live gap. The "Name in the patient's script" picker always started on Devanagari,
so a Tamil front desk changed it for every patient. A new tenant setting, `locale.local_name_script`,
is chosen on Settings → Units & Locale ("Patient name script", one of the nine scripts the picker
offers). Registration starts on it and the desk can still change it per patient. Unset, or
unreadable, it falls back to Devanagari, as before.

It is stored through the existing `PUT /api/setup/settings` (`admin.settings.general.manage`) and
read through `GET /api/setup/settings?category=locale` (`admin.settings.read`, which the desk roles
already hold). No new permission, route or migration.

## Why

A default that suits one region costs every other region a click per patient, and a missed click
records the name in the wrong script.

## Rejected

- Deriving the script from the hospital's state: one rule per region is a guess for border
  districts and multi-script cities; an explicit setting is one choice made once.
- A new endpoint or permission: the locale settings read already serves the desk.
