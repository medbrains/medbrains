---
date: 2026-12-02
title: Production weaknesses are tracked in the private ops space, not the public repo
status: decided
area: docs
---
## What

Owner decision (2026-12-02): descriptions of what production lacks (missing off-site copies,
alerting that does not deliver, unverified encryption or log retention, hand-managed access,
shared-host constraints, sizing) move out of the public runbooks into one page in the private
Confluence ops space, "Production known gaps (private)". The runbooks keep every procedure and
point at that space with one neutral line. Product-level limits of the code (what the deploy kit
does and does not do on any host) stay public.

## Why

The repository is public. A list of a live hospital system's unprotected areas is a target list
for an attacker and helps no reader run a procedure. The private page keeps the risk, the fix and
the owner action together where the people who act on them can see them.

## Rejected

- Leaving the gaps public for transparency: the cost falls on the hospital whose data sits there.
- Deleting them outright: the gaps are real work; losing the list loses the work.
- Rewriting git history to remove the old text: forces every clone to re-fetch and breaks PR
  links. The text remains in history; the fixes, not the wording, close the exposure.
