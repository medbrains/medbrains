---
date: 2026-12-01
title: Brick-owned printed documents reach the renderer through installed sources, so documents-render builds without billing, specialty and clinical notes
status: decided
area: architecture
---
## What

`medbrains-documents-render` no longer depends on `medbrains-billing`, `medbrains-clinical-notes` or `medbrains-specialty` (MB-189). Four of its templates take their data from those bricks: the payer-split bills (`payer_split_insurer`, `payer_split_patient`), the spectacle prescription (`spectacle_prescription`) and the case sheet (`clinical_notes`, which is also filed to MRD once stored). The renderer now owns a small contract, `sources.rs`: a `Source` names a template code, a function that builds its context, and an optional function that runs in the render's transaction after the PDF is stored. `medbrains-wiring` fills a table of the four with the bricks' own functions and installs it from `install_all()`, as the other cross-brick hooks are (docs/decisions/2026-12-01-brick-wiring-crate.md).

For a server with the bricks, nothing changes: the same brick function builds the same context with the same permission and record checks, the payer is the same per template, and the case sheet is filed to MRD in the same transaction. A binary without them answers those templates with the existing "no context builder for template" 400, as it does for any template it cannot fill. The three `shared-brick` lines are deleted from `scripts/brick_edges.baseline.txt`.

A golden test (`crates/medbrains-documents-render/tests/golden_documents.rs`) pins the HTML one template per brick renders from its sample context. A unit test in `medbrains-wiring` runs `install_all()` and fails if any of the four has no installed source, so a missed install shows up (checked on the table, not over HTTP: the render route asks for Gotenberg before it builds a context).

## Why

A brick must build and ship on its own, and a shared brick must not pull domain bricks into every build of itself (scripts/brick_edges.baseline.txt only shrinks). The renderer should only render.

## Rejected

- A trait per brick with an `AppState` field: one more field on the shared state for what four function pointers do.
- Each brick implementing the contract itself: the bricks would then depend on the renderer, an edge the other way.
- One install call per template: four `OnceLock`s and four install functions for what one table does.
- Moving the context builders into the renderer: they read each brick's tables and permissions, which is the coupling being removed.
