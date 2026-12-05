---
date: 2026-12-06
title: The public demo prints its logins on the sign-in page
status: decided
area: auth
---

## What

`GET /api/auth/sign-in-options` adds `demo_login { password, users: [{ label, username }] }`
when three settings are all set: `MEDBRAINS_DEMO_MODE=true`, `MEDBRAINS_DEMO_SIGNIN_USERS`
(`label:username` pairs separated by commas, at most eight) and
`MEDBRAINS_DEMO_SIGNIN_PASSWORD` (one password shared by every demo login). With any of them
unset or blank the field is absent. The server logs a WARN the first time it serves them (not
at startup: the size ratchet freezes `medbrains-auth/src/lib.rs`, where the router is built).
The sign-in page shows them first, in a highlighted accent box titled "Demo
credentials", each value in large monospace with a copy button, and a "Use" button per role
that fills both fields.

## Why

Visitors to the public demo (app.medbrains.in) could not try it without asking for a login.
Printing a password on a public page is acceptable there because the demo holds synthetic data
only and resets every night: the login reaches nothing real and anything a visitor changes is
gone by morning.

The third setting, `MEDBRAINS_DEMO_MODE`, exists so that a hospital copying one setting from
the demo's environment shows nothing: printing a login is an explicit, separate choice. The
WARN makes a mistaken one visible in the hospital's own logs.

## Rejected

- A startup guard that refuses demo mode when any hospital holds patient data the demo seed did
  not create: deciding what the seed created is a heavy, fragile query for a flag only one
  server sets.
- A login hard-coded in the web bundle: every hospital install would ship it.
- One setting per role: the demo's roles change; a list needs no code change to add one.
