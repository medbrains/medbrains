---
date: 2026-12-05
title: The standalone kit installs one hospital, with a code made from its name
status: decided
area: deploy
---

## What

On a new install (no `/etc/medbrains/env` yet) `deploy/standalone/install.sh` writes
`MEDBRAINS_SINGLE_HOSPITAL=true`, the hospital name when given as
`MEDBRAINS_SEED_HOSPITAL_NAME`, and `MEDBRAINS_SEED_HOSPITAL_CODE`. The code is the one given, or
is made from the name, else from the domain's first label: upper-case, each run of other
characters one hyphen, at most 20 characters.

The seed reads the new optional `MEDBRAINS_SEED_HOSPITAL_CODE` when it creates the first
hospital, upper-cases it, and refuses one the `tenants.code` checks would refuse, naming the
setting. Unset, the code is `DEFAULT` as before. The installer ends by printing the hospital's
code, read from the database, and the first admin username.

## Why

On a live install (2026-12-03) sign-in asked for a hospital code on a box that serves one
hospital, and the code it had to be given was the literal `DEFAULT`. Both were fixed by hand on
the box. Single-hospital mode already existed for the OS image; the kit never set it.

Only on a new install: an existing host may serve several hospitals, and single-hospital mode
refuses every sign-in unless exactly one hospital is active. Its first hospital also has its
code already, and the seed never renames it.

## Rejected

- Setting single-hospital mode on every run: one re-run on a multi-hospital host would lock
  everyone out.
- Deriving the code inside the seed from the hospital name: the OS setup and the dev scripts
  give a name too, and a silent change of their sign-in code is not this change's to make.
- Keeping `DEFAULT` and only hiding the field: the code still names the hospital elsewhere, for
  example in the per-hospital export (`TENANT_EXPORT`), where `DEFAULT` names nobody.
