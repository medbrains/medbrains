---
date: 2026-12-02
title: The server picks its bricks with one cargo feature per brick; the default is every brick
status: decided
area: architecture
---
## What

`medbrains-server` has one cargo feature per brick it can be built without: `abdm`, `billing`, `blood_bank`, `camp`, `diet`, `emergency`, `flow`, `home_health`, `hr`, `inventory`, `ipd`, `lab`, `marketing`, `nursing`, `occ_health`, `ot`, `radiology`, `reports`, `research`, `specialty`, `specialty_interventional`, `specialty_other`, and `uhi` (which needs `abdm`, `lab` and `billing`). Each makes that brick's crates optional dependencies. Registration, OPD and Pharmacy have no feature: they are always built in. `default` is every feature, so `cargo build -p medbrains-server`, CI and deploys are unchanged.

It lands in five pull requests, each within the size limit and each leaving the default build unchanged: the shared crates' brick features, the wiring crate's, the server's brick route table, the server's features around its code, then its brick crates made optional. After the last, `cargo build -p medbrains-server --no-default-features` is the Pharmacy + EMR server: no crate of any other brick, multi-brick or not-yet-brick class is compiled (`cargo tree` lists none).

What a feature gates:

- **Routes**: `src/bricks.rs` merges the optional bricks' routers (public, signed-in, portal), each block under its feature. The ABDM staff routes stay in `routes/mod.rs`, behind `#[cfg(feature = "abdm")]`; `routes::abdm`, `routes::uhi` and `routes::portal_pay` are compiled only with their features.
- **Jobs**: a brick job whose brick is left out is not in `services::brick_jobs::start`, which answers `None` for it. The code-blue escalation and the paperless meter are started only with `nursing` and `reports`.
- **Outbox handlers**: payment links, the code-blue page, ABDM linking and UHI answers are registered by `bricks::register_outbox_handlers`, each under its feature; an event of a missing brick falls to the pipeline fallback.
- **Hooks**: `medbrains-wiring` has the same features (`billing`, `camp`, `diet`, `ipd`, `lab`, `radiology`, `research`, `specialty`), forwarded by the server. A hook whose brick is left out stays empty, and the brick that calls it already answers that the module is not installed (refunds, the basket's departments, the brick-owned printed documents, the assistant's research tool).
- **Shared crates that reached into a brick** got a default-on feature for it: `medbrains-dashboard/reports` (placing a report's chart on my dashboard), `medbrains-devices/lab` (posting analyser results; without it a lab message is kept and marked rejected), `medbrains-knowledge/lab` and `medbrains-knowledge/flow` (the critical-value and flow-switch change-set areas; without them the area lists nothing and refuses every proposal, `areas_off.rs`). Their edges stay in `scripts/brick_edges.baseline.txt`: they are optional now, not cut.

Not done yet:

- No CI job builds the Pharmacy + EMR selection yet, so a new unconditional edge to another brick would go unnoticed until someone builds it.
- The web client and the native apps still ship every brick's screens; a server built without a brick answers 404 on its routes.

## Why

The owner's test for this month: a hospital that wants only Pharmacy and EMR gets only those. The brick crates were already free of each other (docs/decisions/2026-12-02-assistant-without-research.md); the server and the wiring crate still linked every brick, so nothing built that set alone. Cargo features are the build-time half of the brick switch: the runtime switch (`gated`, the Modules screen) decides what a hospital sees, the feature decides what a binary contains.

## Rejected

- **One feature per crate**: 45 features nobody would pick by name; a hospital picks bricks, so the features are bricks.
- **Separate binaries per selection**: one release, bricks picked in the core (owner 2026-11-22); features keep one source and one default build.
- **Making Registration, OPD and Pharmacy optional now**: no selection without them is asked for yet, and each has many callers in the shell; their features come with the first selection that leaves one out.
- **Cutting the shared crates' brick edges instead of making them optional**: each is a port of its own (as research was); the optional dependency is the smallest change that keeps every default behaviour.
