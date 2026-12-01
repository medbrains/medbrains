---
date: 2026-11-30
title: Camp sync checks a dispense through a schedule gate the server installs, and hands it off through authz-gate
status: decided
area: camp
---
## What

`medbrains-camp` no longer depends on `medbrains-pharmacy`. It had three uses, all in offline dispense sync:

- **The H/H1 gate on a dispense that already happened** (`pharmacy_sync::gate_camp_dispense`). It called `schedule_gate::enforce_schedule_compliance` and, on a refusal, `rx_safety::file_dispense_refusal_in_tx` with `CAMP_DISPENSE_EXCEPTION`. Camp keeps its own check that no Schedule X, NDPS, controlled or free-text line reached the gate. It now holds a plain `CampDispense` type and a function pointer, `pharmacy_sync::install_dispense_gate`. `medbrains-server`'s `routes::build_router` installs `routes::camp_dispense_gate::gate`, which makes the same two pharmacy calls in the same transaction and files the same note (`pharmacy_sync::exception_note`, with camp's wording unchanged).
- **The hand-off to the pharmacy department.** `pharmacy::hand_order_to_pharmacy` was a wrapper over `medbrains_authz_gate::hand_off`, which camp already depends on. Camp calls it directly with the same `pharmacy_order` / `PHARMACY` hand-off.
- **`PICK_FROM_CATALOGUE`**, the words a typed line is told. It is a plain constant, so it moved to the lowest crate both use, `medbrains_core::pharmacy`. The pharmacy's schedule gate re-exports it at its old path, so the gate and the tests that read it are unchanged.

The `brick-brick runtime medbrains-camp medbrains-pharmacy` baseline line is gone.

Switching pharmacy off for a tenant (module_config) changes nothing here, before or after: camp sync never checked the pharmacy switch, and the gate is installed whenever the router is built. A binary built without the pharmacy brick installs no gate. There, a synced H/H1 dispense is refused with 503 and the device keeps it and retries. A Schedule H dispense is never posted unchecked.

## Why

Through pharmacy, camp compiled the pharmacy brick and, through it, billing and payments, so camp could not ship alone. This uses the same installed-function-pointer pattern as OPD's prescribing lookup (2026-11-30-opd-without-pharmacy.md). That lookup's contract (Reserve and non-formulary findings) does not fit a dispense gate, so camp owns its own one-function contract.

## Rejected

Moving `enforce_schedule_compliance` down: it is the pharmacy's regulatory gate over its prescription and order tables. Passing the gate when none is installed: that would post Schedule H dispenses unchecked. A second copy of `PICK_FROM_CATALOGUE` in camp: the camp sync test checks the two say the same, and a copy can drift.
