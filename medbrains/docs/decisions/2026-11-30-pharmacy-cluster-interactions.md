---
date: 2026-11-30
title: The drug-interaction reader lives in health-services, so the pharmacy's dispense gate does not build OPD's telehealth
status: decided
area: pharmacy
---
## What

`medbrains-pharmacy` no longer depends on `medbrains-telehealth` (OPD brick). Its one use was the pharmacist's medication-safety gate (`rx_safety::check_rx_lines_in_tx`), which read drug–drug interactions through `telehealth::cds::interaction_alerts_for_drugs`. That reader is a plain read of the hospital's `drug_interactions` rules (a shared master, edited through `medbrains-knowledge` change sets), so it now lives in the shared health-service crate as `medbrains_health_services::interactions::alerts_for_drugs`. The query, the case-insensitive both-medicines-present rule and the "fewer than two names, no query" short cut are unchanged. Pharmacy calls it directly. Telehealth's `interaction_alerts_for_drugs` keeps its signature and calls it, so the CDS check endpoint, OPD's prescribing backstop and the knowledge tests are untouched. The `brick-brick runtime medbrains-pharmacy medbrains-telehealth` baseline line is gone.

Switching OPD off for a tenant (module_config) changes nothing here, before or after: the dispense gate always ran the interaction read, and it still does. Because the reader is no longer behind an installed hook, a binary built without OPD still checks interactions at dispense.

## Why

Through telehealth, pharmacy's build compiled an OPD-brick crate, and a pharmacy-only hospital could not build pharmacy alone. An installed port (the pattern used for refunds) would have given a pharmacy-only binary a safety gate with a missing check: it would either skip interactions (fail open) or refuse every dispense. A shared reader of a shared master has neither problem.

## Rejected

A port owned by pharmacy and installed by the server: for a blocking safety check, a missing implementation has no safe answer. Moving `DrugInteractionAlert` to `medbrains-core` and re-exporting it from telehealth: re-exports are not allowed (ENGINEERING.md), and pointing OPD and the knowledge tests at the new path would take this PR over the 10-file limit. Telehealth maps the shared alert into its wire type instead. A follow-up can point OPD and `medbrains-knowledge`'s tests at health-services, delete telehealth's wrapper, and cut the `shared-brick dev medbrains-knowledge medbrains-telehealth` edge.
