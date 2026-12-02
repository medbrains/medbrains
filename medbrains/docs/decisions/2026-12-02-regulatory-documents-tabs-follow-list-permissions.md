---
date: 2026-12-02
title: Regulatory and Documents tabs show, and fetch, only for roles their list routes serve
status: decided
area: authz
---
## What

Failure that could recur: a nurse saw Checklists, PCPNDT and Submissions on `/regulatory`, and
Generated documents and Review schedule on `/admin/documents`; opening one sent a list read the
server refuses with 403 (authorization rule 8, found by the daily robustness crawl). The ADR tab
also sent the device-report read she lacks, and Mock surveys showed her an empty tab.

Fix: each tab and its panel are gated on the code its list route checks:
`regulatory.checklists.list` (Checklists, Mock surveys), `regulatory.pcpndt.list`,
`regulatory.calendar.manage` (Submissions), `documents.audit.list` (Generated documents),
`documents.review.list` (Review schedule). The ADR tab shows for `regulatory.adr.list` or
`regulatory.materiovigilance.list`; each of its two reads is enabled on its own code, and a table
the role cannot read says so instead of "No data found". The review tab's template picker reads
only with `documents.templates.list`.

Open question for the owner, not changed: `GET /regulatory/submissions` is served on
`regulatory.calendar.manage`, a write code. A `regulatory.submissions.list` code would be created
in Rust first if read-only compliance roles should see submissions.

## Why

A tab that opens onto a refused read shows an error or a hole, and an empty list reads as a fact
about the hospital. The gate on a read must be the code the server checks, not a neighbouring one.

## Rejected

- Granting these list codes to nurses: widens access to make a screen quiet.
- Hiding the device-report table entirely: it needs the table moved to its own file (about 400
  changed lines, over the PR size limit); its honest "cannot view" title is a follow-up candidate.
