---
date: 2026-11-30
title: Storefront refunds reach payments and billing through ports the server installs, not crate dependencies
status: decided
area: pharmacy
---
## What

`medbrains-pharmacy` no longer depends on `medbrains-billing` or `medbrains-payment-gateway`. Both were used in one place: issuing an online-store refund (`storefront/refunds.rs`). An online refund went through `payment_gateway::refund::refund_payment`, and a cash refund against the bill went through `billing::posting::post_refund`. Pharmacy now holds two small plain types (`OnlineRefund`, `CashRefund`) and a pair of function pointers (`RefundPorts`, installed with `refunds::install_refund_ports`). `medbrains-wiring`'s `install_all` (called from the server's `routes::build_router`) installs `pharmacy_refund_ports::PORTS`, which call the same two functions with the same arguments: the amount owed, never "all that is left", the same reason text, cash mode, and the same reference and issuer. The handler's error type moves from the gateway's `OnlineError` to pharmacy's `IssueError`, which hands the gateway's own response through unchanged, so a provider that cannot refund still answers 422 and one that does not answer still answers 503, with the same body. The `brick-brick runtime medbrains-pharmacy medbrains-billing` and `… medbrains-payment-gateway` baseline lines are gone.

Switching billing or payments off for a tenant (module_config) changes nothing here, before or after. The refunds route is gated on the pharmacy module only, and the ports are installed whenever the router is built. A binary built without those bricks installs no ports. There, issuing a refund answers 503 and the refund stays owed (`pending`), never marked issued with no money moved.

## Why

Through billing and payment-gateway, pharmacy's build compiled the billing brick's crates (billing, payment-gateway, doctor-payouts). A pharmacy-only hospital could not build the pharmacy brick alone. This uses the same installed-function-pointer pattern as OPD's prescribing lookup (2026-11-30-opd-without-pharmacy.md).

## Rejected

Moving `post_refund` and `refund_payment` into a lower crate: they are billing's balance rules and the gateway's exactly-once provider logic, and moving them would drag both bricks' internals down. An outbox event: a refund is issued while the cashier waits, and the provider's refusal has to reach the screen in the same request. Treating a missing port as success: it would mark money as refunded when none moved.
