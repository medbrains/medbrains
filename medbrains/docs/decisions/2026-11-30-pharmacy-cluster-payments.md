---
date: 2026-11-30
title: Payments release a prepaid pharmacy delivery through a hook the server installs, not a crate dependency
status: decided
area: billing
---
## What

`medbrains-payment-gateway` no longer depends on `medbrains-pharmacy-delivery`. Its one use: once gateway money posts to a bill (`settle::record_invoice_payment`), it called `pharmacy_delivery::pay::release_paid` in the same transaction, so a home delivery the patient paid for in advance goes out. Payments now hold one function pointer (`settle::install_on_invoice_paid`). `medbrains-server`'s `routes::build_router` installs `routes::invoice_paid_hook::release_paid_deliveries`, which calls the same function with the same transaction, tenant and invoice. It runs at the same point, only after a payment actually posted, and an error still rolls the posting back. The `brick-brick runtime medbrains-payment-gateway medbrains-pharmacy-delivery` baseline line is gone.

Switching pharmacy off for a tenant (module_config) changes nothing here, before or after: the release always ran after a posting, and it still does whenever the router is built. With pharmacy off, no delivery is waiting, so nothing is released. A binary built without the pharmacy brick installs no hook and has no deliveries to release. The router is built before the outbox worker starts, so queued payment-link work never runs without the hook.

## Why

The billing brick's payment crate compiled the pharmacy brick's delivery crate, and billing could not build or ship without pharmacy. This uses the same installed-function-pointer pattern as the storefront refunds (2026-11-30-pharmacy-cluster-refunds.md) and OPD's prescribing lookup.

## Rejected

An outbox event: the delivery would open after the payment commits rather than with it, and a failure would no longer roll the posting back. Behaviour must not change. A list of hooks: only one brick waits on payment today.
