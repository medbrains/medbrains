---
date: 2026-12-01
title: OPD closes a visit nobody called once its clinic day ends, as cancelled and "not seen", never charged
status: decided
area: opd
---
## What

A hospital with OPD auto-close on (`tenant_settings` `opd.auto_close_after_minutes`, decided
2026-11-17) now also has OPD close every visit the front desk registered and nobody called in the
system, once the clinic day of its queue row has ended. "Ended" is the hospital's own date
(`tenants.timezone`, through `hospital_time::tenant_local_today`), never UTC or the server's.
Refs #6289.

- Which visits: OPD encounter still `open` (never started), its own (`primary`) queue row
  `waiting` or already `expired` by the day rollover, `called_at` empty, `queue_date` before the
  hospital's today. A visit that was called or started is not touched here: somebody saw that
  patient, and the existing minutes-after-called close (or the doctor) owns it. Nor is a visit with
  anything clinical recorded on it (vitals, a consultation or clinical note, a diagnosis, a
  prescription, a lab, radiology or procedure order not deleted): those screens do not require
  Call, so a visit can be seen without it, and such a visit waits for a person to close it.
- What happens: the visit goes to `cancelled` with `encounters.close_reason = 'unseen_day_end'`
  (migration 1500 widens the check NOT VALID, 1501 validates it without blocking writes), its waiting queue row to `expired`, and an audit row
  `opd.visit.closed_unseen` by the system. No consultation charge, no bill finalised, no
  `opd.consultation.completed` event, the appointment left as it is.
- Where: `medbrains_opd::unseen_close`, run by the same five-minute pass as auto-close, its own
  transaction per hospital, at most 500 visits a pass.
- Screens: the OPD queue (any date) and the visit timeline say "Auto-closed — not seen".
- A doctor who saw the patient without calling them in can press "Complete visit" on a waiting row
  (same close as from consultation, fee included, `opd.token.manage` as before).
- Setting off: nothing changes; visits stay open as they did.

## Why

Measured 2026-12-01 on a live single-hospital install: 99 OPD visits, all `open`, none ever
completed. The desk registers patients, the doctor consults on paper, so nobody calls them in and
the auto-close never fires (it only takes called rows). Queues, today's counts and reports were
wrong. The end of the clinic day is the earliest moment the system can know a patient is no longer
waiting: closing after N minutes from registration would drop real patients still in a long queue.

## Rejected

- **Close an uncalled visit N minutes after registration**: a busy OPD keeps patients waiting for
  hours; it would close visits under patients still in the room (also rejected on 2026-11-17).
- **Close it as `completed`, or through the doctor's close**: reports would count a consultation
  the system has no record of, and the consultation fee would be charged with auto-billing on.
- **A new `encounter_status` value** (for example `expired`): truer, but every exhaustive match,
  report and the TypeScript types would change in a safety PR; `cancelled` plus `close_reason`
  says the same and is already excluded from consultation counts. Owner may still ask for it.
- **Marking the appointment `no_show`**: the patient came; it would inflate the no-show rate.
- **Doing it in the queue rollover**: the rollover runs for every hospital with no setting and no
  audit row; this is a per-hospital choice and a recorded system action.
