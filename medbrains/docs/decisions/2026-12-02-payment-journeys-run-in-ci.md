---
date: 2026-12-02
title: The payment journeys run in CI, against stand-ins, and a skipped one is named
status: decided
area: ci
---

## What

The E2E workflow's Playwright shards now start the server with the card machine simulator on
(`MEDBRAINS_POS_SIMULATOR=true`) and with Razorpay's and Cashfree's API bases pointed at the
stand-ins the journeys start themselves (`RAZORPAY_API_BASE_OVERRIDE`,
`CASHFREE_API_BASE_OVERRIDE`), and set `E2E_RAZORPAY_MOCK_PORT` and `E2E_CASHFREE_MOCK_PORT`.
The online, card machine, link, provider switch and finance journeys run on every E2E run.

The journeys that start a Razorpay or Cashfree stand-in move from the `journeys` Playwright
project to a `payments` project with `workers: 1`. Each stand-in listens on one fixed port,
because the server has one API base per provider; with CI's three workers, two of those files
running at once failed with `EADDRINUSE` (measured: 4 of the 7 tests that started). One worker for those files,
the rest of the suite still parallel beside them, and 14 of 14 pass on three workers.

`scripts/check_e2e_ran.py` names, in the job log and summary, every test a shard skipped because
a stand-in was not set up, so a payment journey that stops running is seen in the run that
stopped it.

## Why

Those journeys skipped themselves unless the three settings were present, and CI set none, so
CI never ran them. Since #5264 the generic settings endpoint refuses the `payments` category,
and seven online payment journeys failed at their first step. Nobody saw it for weeks: a
skipped test is green. The daily local run found it (#6289).

The stand-ins are the same ones the journeys use locally: in-process Node servers on fixed
loopback ports and a debug server. No secret and no outside network are needed.

## Rejected

- **Leaving the skips, run only by the daily local run.** That is how the regression hid.
- **Failing a shard on any skip.** Some skips are legitimate (`payments-live` needs real test
  keys and is not in CI's projects); a named warning is enough to see it, and failing the
  shard would block the report the run exists to produce.
- **A port per worker.** The server reads one API base per provider at start, so every worker
  would need its own server.
- **One worker for the whole `journeys` project.** It would serialise about 2,000 tests to protect
  seven files.
- **Separate mock processes started by the workflow.** The journeys read the stand-in's state
  (orders, refunds, links) in-process; a second process would need a protocol for that.
