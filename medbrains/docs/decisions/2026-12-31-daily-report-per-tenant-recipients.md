---
date: 2026-12-31
title: Per-hospital recipients for the standalone daily OPD report
status: decided
area: deploy
---

## What

`medbrains-daily-report` now resolves recipients per tenant from
`tenant_settings` (`category = 'reports'`, `key = 'daily_report_to'`,
JSON string or JSON array of email addresses).

- On a multi-hospital server (`tenant_count > 1`), a tenant without
  `reports.daily_report_to` is skipped and logged; it never falls back
  to `DAILY_REPORT_TO` or to another hospital's list.
- On a single-hospital server (`tenant_count == 1`), `DAILY_REPORT_TO`
  remains the fallback when `reports.daily_report_to` is unset (or if the
  lookup grant has not been refreshed yet).
- `db-roles.sh` grants `medbrains_report` column-level `SELECT` on
  `tenant_settings (tenant_id, category, key, value, deleted_at)` with a
  `RESTRICTIVE` RLS policy limiting reads strictly to
  `category = 'reports' AND key = 'daily_report_to'`.

## Why

Previously every active hospital's report (and failure email) went to the
same `DAILY_REPORT_TO` env variable. On a multi-tenant server that leaked
each hospital's doctor names, department names, and visit counts to the
other hospital's management (#6058). Adding the `RESTRICTIVE` policy keeps
other `tenant_settings` rows (API keys, SMTP settings, auth policies)
unreadable by `medbrains_report`.

## Rejected

- **Sending to `DAILY_REPORT_TO` as a fallback on multi-tenant servers:**
  keeps the cross-tenant leak path open whenever a new hospital is
  onboarded without configuring its recipients.
- **Unrestricted `SELECT` on `tenant_settings` for `medbrains_report`:**
  would expose non-report settings within the active tenant if the SQL
  were ever changed.
