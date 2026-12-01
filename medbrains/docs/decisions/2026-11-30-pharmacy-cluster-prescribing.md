---
date: 2026-11-30
title: IPD discharge raises its take-home pharmacy order through a maker the server installs, and hands it off through authz-gate
status: decided
area: ipd
---
## What

`medbrains-ipd-post-discharge` no longer depends on `medbrains-pharmacy`. It had two uses, both in `discharge_meds` when the `rx_dispensed` step bags the take-home medicines (#5953):

- **Making the order.** It called `pharmacy::create_order_in_tx` with a `CreateOrderRequest`. IPD now holds plain `DischargeOrder` / `DischargeLine` types and a function pointer, `discharge_meds::install_order_raiser`. `medbrains-server`'s `routes::build_router` installs `routes::discharge_order::raise`, which builds the same request (a `discharge` dispense tied to its summary, with the same note and no prescription, package, store or overrides) and calls the same pharmacy function in the same transaction. Every check a counter order gets still runs.
- **Handing the order to the pharmacy.** `pharmacy::hand_order_to_pharmacy` was a five-line wrapper over `medbrains_authz_gate::hand_off`, which IPD already depends on. IPD now calls `hand_off` directly with the same `pharmacy_order` / `PHARMACY` hand-off.

The idempotency check, the "nothing sold here" short cut and the refusal path (`refuse_unbagged_step`) are unchanged. The `brick-brick runtime medbrains-ipd-post-discharge medbrains-pharmacy` baseline line is gone.

Switching pharmacy off for a tenant (module_config) changes nothing here, before or after: the maker is installed whenever the router is built, and the step never checked the pharmacy switch. A binary built without the pharmacy brick installs no maker. There, a discharge with medicines sold here gets a refusal ("no pharmacy module to make the take-home order"), and pharmacy staff are notified as for any failed bagging. The step is never stamped with no order behind it.

## Why

Through pharmacy, IPD's discharge crate compiled the pharmacy brick and, through it, billing and payments. An IPD-only build was impossible. OPD's prescribing lookup (2026-11-30-opd-without-pharmacy.md) does not fit here, because the discharge raises an order and runs no Reserve or formulary policy. So this is the same installed-function-pointer pattern with its own one-function contract.

## Rejected

Moving `create_order_in_tx` into a lower crate: it is the pharmacy's order path, with its stock, schedule and safety gates. Treating a missing maker as "nothing to bag": that ticks "meds dispensed" with no order, which is exactly the #5953 failure. An outbox event: the step must be refused in the same request when the order cannot be made.
