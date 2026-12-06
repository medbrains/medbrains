---
date: 2026-12-06
title: OPD auto-close also closes open visits the queue already dropped
status: decided
area: opd
---

## What

When a hospital sets `opd.auto_close_after_minutes`, the auto-close pass now also closes an open
visit (`open` or `in_progress`) whose primary queue row the queue has already let go of, once that
many minutes have passed since check-in (`encounters.created_at`):

- the primary row is `expired` and its `queue_date` is before the hospital's local today (the
  end-of-day rollover moved it and the visit stayed open), or
- the visit has no live primary row, only a soft-deleted one.

A visit that still has a live primary row `waiting`, `called` or `in_consultation` is left to the
existing rules, whatever its other rows say. The close is the same close (`close_visit_in_tx`):
visit, appointment, consultation charge and bill as the hospital's billing settings say, token, and
the `opd.consultation.completed` event, with `close_reason = 'auto_inactivity'`. The queue row is not
changed: an expired row stays `expired`, a deleted row stays deleted. The audit row
`opd.visit.auto_closed` gains `reason`: `started`, `never_called`, `queue_expired` or
`queue_deleted`; `never_called` stays as it was. Live rows are claimed first; together they are at
most 500 per hospital per pass. A visit closes once: the pass takes only visits still open, locked,
in one transaction. No new setting, permission or migration; the setting's help text is unchanged.

The Rust `QueueStatus` gains `Cancelled` and `Expired`, which the Postgres enum already had
(migration 1003): reading an expired row failed to decode before.

First-run effect: a hospital that already has the setting on and has old visits whose queue rows
expired or were deleted gets them closed on the first pass after this ships, up to 500 per pass,
each charged and billed as its billing settings say and each firing the completed event. At the
live hospital that prompted this, that is 103 visits (99 expired, 4 deleted).

## Why

The 2026-12-03 change closes visits whose queue row is still live. At a live hospital 103 visits
stayed `open` for good because the rollover had already moved their rows to `expired` (99) or the
rows were deleted (4), so auto-close never saw them and the records kept stale open visits. The
owner approved closing them by the same setting.

## Rejected

- Setting the expired or deleted queue row to `completed`: rewrites the rollover's record that the
  patient was never seen that day, and would bring a deleted row back into reads.
- A one-off backfill migration: fixes this hospital once and leaves the next expired visit open; it
  would also close visits at hospitals that keep the setting off.
- Closing every open visit with no active queue row whatever its row's status (`completed`,
  `no_show`, `cancelled`): those are other bugs with other owners, not the rollover gap.
- Counting the window from the queue row: a deleted visit may have no usable row time, and check-in
  is the visit's own.
