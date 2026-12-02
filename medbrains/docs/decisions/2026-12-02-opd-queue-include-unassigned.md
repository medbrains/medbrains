---
date: 2026-12-02
title: The OPD queue's doctor filter can include visits assigned to no doctor
status: decided
area: opd
---
## What

`GET /api/opd/queue` takes `include_unassigned=true`. With `doctor_id` or `mine` it widens the
doctor match to `(q.doctor_id = $n OR q.doctor_id IS NULL)` (`crates/medbrains-opd/src/my_patients.rs`);
without a doctor it changes nothing. It applies to the day's queue and to `earlier_open` alike. The
read stays in the same tenant transaction with the same per-row access check
(`record_access::withhold_queue`), so it never lists a row the unfiltered queue would not; there an
unassigned visit outside the caller's care is dropped, so My patients holds only visits the doctor
could open (one the check cannot answer stays, marked: an outage is never an empty list). The web
queue's "My patients" sends it (follow-up to #6453).

## Why

Owner decision 2026-12-02: at the first hospital one front-desk account registers everyone, usually
without a consultant, so a doctor's "My patients" was empty and the patients they were seeing were
only reachable by switching the filter off.

## Rejected

- Matching unassigned visits in the browser from the unfiltered queue: it reads every doctor's rows
  to show a few, and the earlier-days panel would need the same twice.
- Assigning a visit to the doctor who opens it: start sets no doctor, and the encounter route leaves
  the queue row unassigned; a change of its own.
