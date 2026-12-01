---
date: 2026-11-30
title: The order basket sends orders to departments the server registers, not to the bricks it builds against
status: decided
area: server
---
## What

`medbrains-order-basket` no longer depends on `medbrains-lab`, `medbrains-radiology`, `medbrains-diet` or `medbrains-pharmacy` (MB-188). It names what it needs from them in `departments.rs`: a `Departments` value with one slot per department, each a plain function pointer (place a lab, radiology or diet order inside the basket's transaction; grant lab access after commit; run the pharmacy's medication safety checks and say which of its blocks can be overridden), and the plain types those need (`OrderFor`, `DrugToCheck`, `DrugWarning`). `medbrains-wiring`, the crate that joins bricks for the server (docs/decisions/2026-12-01-brick-wiring-crate.md), fills the slots in `order_departments.rs` and installs them from `install_all()` with `departments::install`, a `OnceLock` set before any request is served, as the other cross-brick hooks are.

For an enabled brick nothing changes: the same request reaches the same brick function, unbilled, in the same transaction and savepoint, and the same warnings come back in the same order. An order whose brick is not in the build, or that the hospital switched off in `module_config` (the check every gated route uses, a brick being off when one it needs is off), now gets a `DEPARTMENT_UNAVAILABLE` block on the check that cannot be overridden, so the sign is refused with the existing 400 and nothing is ordered. Before this, a basket wrote lab, radiology and diet orders for a hospital that had switched those departments off. Drugs are prescriptions on the visit (the OPD brick) and are not gated on the pharmacy module, so a Registration + OPD hospital prescribes from the basket as before; a build without the pharmacy's safety checks blocks every drug rather than sign one unchecked.

## Why

A brick must build and ship on its own (scripts/brick_edges.baseline.txt only shrinks). The basket pulled four department bricks into every build of itself. The function pointers follow the Anthropic sign-in cut (#6352): no new crate and no `AppState` field. The adapters live in `medbrains-wiring`, not the server, so the server shell does not grow.

## Rejected

A trait object per department (`OrderTypeHandler` with a `place(&BasketItem)`): each implementation would match the item kind back out of the enum, and every method needs a boxed future anyway, so it is the same function pointers with a vtable and a runtime type check. Implementing the contract inside each brick: the brick would then depend on the basket, a new brick-to-brick edge the other way. Moving the item types into a shared crate: the bricks never see them, only the server adapters do, so the basket keeps them. Refusing with 403 or a new status: the screen already shows a 400's message and the check's blocks, so the response shape stays.

It lands in four stacked pull requests, each within the review size: the contract with the lab; radiology and diet; the pharmacy's safety checks; then the `module_config` refusal.

Not done here: `medbrains-pharmacy` is still in the basket's dependency tree through `medbrains-opd` (the `opd -> pharmacy` edge, MB-183).
