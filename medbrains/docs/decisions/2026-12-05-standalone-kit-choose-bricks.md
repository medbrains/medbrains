---
date: 2026-12-05
title: A standalone install can choose its bricks, read once when the first hospital is made
status: decided
area: deploy
---

## What

`MEDBRAINS_BRICKS` (a comma-separated list of brick ids) chooses the bricks a new install switches
on. `install.sh` writes it to `/etc/medbrains/env` on a new install. When the seed creates the
first hospital, in the same transaction, it writes a `module_config` row for every brick in
`bricks::BRICKS`: `enabled` for the chosen ones and everything they need
(`bricks::with_dependencies`), `disabled` for the rest, add-ons included. An id that names no
brick refuses the whole list, and the seed with it. Unset, nothing changes: every edition brick
is on, as before.

## Why

On a live install (2026-12-03) a hospital that uses a few modules got every brick switched on
and had them switched off by hand on the Modules screen. The choice belongs to the install.

Every brick gets a row, not only the chosen ones, because an edition brick with no row counts as
on (`entitlement.rs`, "absent = on"). Read only when the first hospital is created: on a later
start the same list would switch off bricks an operator turned on since, and a host that adds the
line later would lose every brick it uses without a row.

## Rejected

- Applying the list on every start: it would undo the Modules screen.
- Skipping unknown ids with a warning: a typo (`pharmcy`) would seed a hospital without a module
  it asked for, found only when someone needs it.
- Checking ids in `install.sh`: it has no brick list of its own, and a copy would drift from
  `bricks.rs`. The script checks only the shape (`a-z`, `_`, commas).
- A positional argument: the script already takes four, and the other install choices are
  environment settings.
