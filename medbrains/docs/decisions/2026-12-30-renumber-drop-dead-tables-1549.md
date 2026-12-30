---
date: 2026-12-30
title: "Failure: duplicate migration version 1548 on main"
status: accepted
area: db
---

## What
Renumber `1548_drop_dead_unused_tables.sql` (merged 2026-12-29 in #7050) to `1549_drop_dead_unused_tables.sql`, keeping `1548_public_doctalk_directory_lookup.sql` (merged 2026-12-27 in #7238) at version `1548`.

## Why
`make -C medbrains check-migrations` failed with a hard error: `duplicate migration versions: [1548]`. Two PRs merged on different days both picked `1548`. SQLx identifies migrations by numeric prefix, so leaving a duplicate breaks migration checks and boot-time ordering.

## Rejected
- Renumbering `1548_public_doctalk_directory_lookup.sql`: it landed two days earlier (#7238), so environments built between Dec 27 and Dec 29 already recorded version `1548` for that file.
