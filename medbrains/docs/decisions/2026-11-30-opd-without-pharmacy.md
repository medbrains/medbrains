---
date: 2026-11-30
title: OPD asks the pharmacy catalogue through a lookup the server installs, not a crate dependency
status: decided
area: server
---
## What

`medbrains-opd` no longer depends on `medbrains-pharmacy`. Its one use was the prescribing policy (`rx_policy::enforce_rx_policy`, shared with the CPOE order basket): which lines are AWaRe Reserve antibiotics or non-formulary, read from the pharmacy catalogue by `rx_safety::policy_findings_in_tx`. OPD now holds a small `PolicyFinding` type and a function pointer, `rx_policy::install_policy_lookup`; `medbrains-server`'s `routes::build_router` installs `routes::rx_policy_lookup::lookup`, which calls the same pharmacy function and maps its findings. Same query, same rules, same refusals and stewardship requests; the `brick-brick runtime medbrains-opd medbrains-pharmacy` baseline line is gone.

Switching the pharmacy brick off at runtime changes nothing here, before or after: the lookup is installed whenever the router is built, and it reads `pharmacy_catalog` directly, as it did. A binary built without the pharmacy brick installs no lookup and prescribing has nothing to answer for: there is no catalogue to mark a medicine Reserve or non-formulary, and the dispense gate that enforces stewardship is the pharmacy's.

## Why

Through pharmacy, OPD's cold build compiled payment-gateway, billing and their dependants, an ~80 s sequential chain, and a hospital that wants OPD without pharmacy could not have it. The installed function pointer is the pattern already used for the Anthropic sign-in (2026-11-30-anthropic-auth-out-of-server-services.md).

## Rejected

Moving `rx_safety`'s catalogue query into a lower crate: it is pharmacy's rule over pharmacy's table and shares helpers with the dispense gate, so it would drag pharmacy code down and split one rule across two crates. A trait with one implementation: same effect, more code. Refusing to prescribe when no lookup is installed: it would block every prescription in a hospital without the pharmacy brick, where no line can be Reserve or non-formulary.
