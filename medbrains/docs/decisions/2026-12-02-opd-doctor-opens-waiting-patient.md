---
date: 2026-12-02
title: A doctor opens a waiting OPD patient in one click, and the queue starts on My patients
status: decided
area: opd
---
## What

PR 2 of the doctor's OPD flow (UI plan approved by the owner on 2026-12-02; PR 1 was #6427; #6289).

"Open OPD visit" on a queue row is enabled for a waiting patient when the user holds
`opd.token.manage`, the code `PUT /opd/queue/{id}/call` and `/start` check. Pressing it calls the
token, then starts the consultation, then opens the visit (`pages/opd/open-visit-steps.ts`,
`use-open-queue-visit.ts`). The same endpoints and clinical events as the desk's buttons, in order;
the first refusal stops the walk and shows its reason with Try again. A "not found" means somebody
moved the row first: the row's status is re-read and the walk carries on from there (open it if a
colleague already started it, start it if they only called it). If the status did not move, the
refusal was real (another department's visit) and is shown. Users without `opd.token.manage` keep
today's rule: open only a called or started visit. The desk's Call and Start buttons stay.

"My patients" is on by default for the `doctor` role and off for others; the choice is kept per user
in this browser with Mantine `useLocalStorage`, the mechanism the menu's Advanced group already uses.

**Owner decisions (2026-12-02, accepted).**

1. **My patients includes visits with no doctor**: at the first hospital one desk account registers
   everyone without a consultant. `GET /opd/queue?doctor_id=<me>&include_unassigned=true` adds
   `OR q.doctor_id IS NULL` in the same tenant transaction and per-row access check, so it lists
   nothing the unfiltered queue does not; such rows carry an "Unassigned" badge. The server change
   is its own pull request (size limit). Opening one does not assign it (see Rejected).
2. **Only the Open button opens the visit.** Unchanged.
3. **An earlier day's waiting patient opens without the call**: waiting, start, open.
   `PUT /opd/queue/{id}/start` takes a waiting row and moves the token to `serving`, which redraws
   the board without the spoken `TokenCalled`; no server change. Today's rows keep call, start, open.

## Why

At the first hospital no OPD visit was ever completed, and a doctor could not open a waiting patient
without first doing the token desk's two steps. The permission the server checks for those steps is
the gate, so the control promises only what the server will accept (authorization rule 7).

## Rejected

- Opening the row on a click anywhere in it: the action buttons sit inside the row, so a click on
  Call would also open the visit, and a table row is not keyboard-operable. The Open button is.
- Calling `/start` alone for today's patient (the server accepts a waiting row): it skips the call, so the waiting-room
  board never announces the token.
- A server-side preference for My patients: no such mechanism exists, and one browser per doctor's
  desk is the common case.
- Calling an earlier day's waiting patient: the call announces the token on the waiting-room board.
- Assigning an unassigned visit to the doctor who opens it: start sets no doctor, and the only route
  that does (`PUT /opd/encounters/{id}`) leaves the queue row unassigned. Its own change.
