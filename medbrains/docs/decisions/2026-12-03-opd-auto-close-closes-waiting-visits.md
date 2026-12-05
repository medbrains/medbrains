---
date: 2026-12-03
title: OPD auto-close also closes visits nobody called, counted from check-in
status: decided
area: opd
---

## What

When a hospital sets `opd.auto_close_after_minutes`, the auto-close pass now also closes a visit
whose primary queue row is still `waiting`, once that many minutes have passed since the queue row
was created (check-in). Called and in-consultation visits behave as before, counted from the call.

The close is the same close as before (`close_visit_in_tx`): visit, appointment, consultation charge
and bill as the hospital's billing settings say, token, and the `opd.consultation.completed` event.
The visit carries the existing `close_reason = 'auto_inactivity'`, so every screen shows "Closed
automatically". The difference is kept in the audit row: `opd.visit.auto_closed` now carries
`never_called: true` for a visit closed from waiting and `false` otherwise, and the pass logs how many
it closed that way. No new setting, no new permission, no migration. The setting's help text on the
OPD page says that waiting patients close too.

Not done: existing open visits are not backfilled by this change. Turning the setting on at a hospital will,
on its next pass, close every waiting visit older than the window, up to 500 per pass; that is the
same as the existing behaviour for old called visits. A hospital that already has the setting on gets the same on the first
pass after this ships: every visit still waiting past its window closes, audited as never called.

## Why

At small clinics nobody presses "Call": the doctor sees the patient and moves on. Visits stay
`waiting` forever; one live clinic had 103 open visits spanning ten days and a board that never
cleared. The owner's instruction: "call button is not needed if auto close is set".

This **reverses**, at the owner's instruction, the 2026-11-17 auto-close row in
[`../DECISIONS.md`](../DECISIONS.md), which rejected "closing patients still waiting (drops real
patients nobody has seen)" and whose code said "a patient still waiting is never touched".

Clinical trade-off, stated plainly: an uncalled visit is now closed **as if seen**. A patient who
left without being seen is recorded as a completed visit and, where the hospital's OPD auto-billing
is on, charged a consultation and given an issued bill. The audit row's `never_called` is the only
place that tells the two apart. A hospital where patients often leave unseen should leave the setting
off, or keep pressing "Call".

## Rejected

- A separate end-of-day "not seen" sweep with its own setting, outcome and no charge: the first
  design, dropped by the owner in favour of one setting.
- A new `close_reason` value (`auto_inactivity_uncalled`): needs a migration to widen the CHECK on
  `encounters.close_reason`, and every screen to learn a new word, for a distinction the audit row
  already carries.
- Measuring a waiting visit from `updated_at`: any edit to the row would restart the clock.
