---
date: 2026-12-01
title: Saving the AI settings changes only what was sent, and the assistant shows only to those allowed to use it
status: decided
area: ai
---

## What

- `PUT /api/admin/ai-settings` takes each field as optional and merges in the database
  (`existing || changes`, `RETURNING value`). `assistant_enabled`, `api_key_secret` and any other
  stored key survive a save; a soft-deleted config starts again from nothing.
- The card shows the hospital's AI switch (`assistant_enabled`) beside the typed-actions switch.
- The floating assistant launcher renders only for users who hold `ai.assistant.use`, the
  permission every assistant call needs, and fetches nothing without it. The critical-alert
  stream mounted beside it keeps running: it has its own permission (`lab.reports.view`).

This is the first of three pull requests. The second offers India-safe providers (`off`,
on-prem, Bedrock in India, Anthropic for synthetic data) and shows where calls go; the third
applies the owner's gateway decisions D1 and D2 (local only by default; a missing switch means
off) with the migration that keeps today's AI users on.

## Why

An admin who turned AI off got it back by saving the model: the save rewrote the whole config
as `{provider, model, typed_actions}`. The launcher showed to users the server would refuse.

## Rejected

- Read-modify-write in Rust: a key written between the read and the write is lost.
- Keeping the whole-body PUT and adding `assistant_enabled` to it: the next new key would be
  dropped the same way.
- Hiding the launcher by unmounting it in the shell: that would also stop the critical-alert
  stream, which users without the assistant still need.
