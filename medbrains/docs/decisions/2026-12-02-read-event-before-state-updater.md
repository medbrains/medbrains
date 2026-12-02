---
date: 2026-12-02
title: Read an input's value in the handler, never inside a state updater
status: decided
area: web
---

## What

Failure and fix. In Pharmacy, online returns, "Receive the return", the "seal unbroken" box
would not stay ticked, so a pharmacist could not record that a returned pack was sealed, and
every pack went to quarantine. The daily run's storefront journey found it (#6289).

Fix: read the value into a local in the handler and pass that to the updater. The quarantine
destroy form (`set` in `pages/pharmacy/quarantine.tsx`) had the same shape and is fixed the same
way. A test ticks, unticks and ticks the box and checks that `sealed: true` is sent.

## Why

The handler read the event inside the updater,
`setSealed((s) => ({ ...s, [id]: e.currentTarget.checked }))`. React sets `currentTarget` only
while the handler runs and clears it to `null` afterwards. When React can compute the new state
at once (the first change in a quiet component) the updater runs inside the handler and works;
when it runs later, during render, it throws reading `checked` of `null`, and the box stays
unticked. A sealed pack then reaches the server as opened and is quarantined instead of
restocked.

## Rejected

- **`e.target` instead of `e.currentTarget`.** It survives, but only by accident of React's
  internals; a local says what it means.
- **Rewriting the dialog on React Hook Form.** Correct, but a larger change than the bug, in a
  pharmacy stock decision; the local fixes the cause.
