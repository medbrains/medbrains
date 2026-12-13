---
date: 2026-12-13
title: "Composite (created_at, id) keyset cursors for chronological UUIDv4 feeds"
status: decided
area: api-performance
---

## What
Added `KeysetCursor` (`(DateTime<Utc>, Uuid)` encoded as a 32-char URL-safe base64url token of `8B big-endian micros || 16B UUID`) and `KeysetPage<T>` / `next_cursor_from_overfetch` in `medbrains-server-core::pagination`, and wired `?after=<cursor>` keyset pagination + `X-Next-Cursor` response headers onto `list_audit_log` and `list_access_log` with deterministic `ORDER BY created_at DESC, id DESC`.

## Why
MedBrains primary keys are random UUIDv4 (`gen_random_uuid()` / `Uuid::new_v4()`), so single-UUID cursors cannot sort chronologically. `OFFSET + LIMIT` incurs `O(offset)` scans on append-heavy compliance tables (`audit_log`, `access_log`) and duplicates or skips rows under concurrent inserts. Composite `(created_at, id) < ($ts, $id)` keyset queries run in `O(log n)` with stable pagination and preserve 100% backwards compatibility with existing `?page=` callers.

## Rejected
- **Single-UUID `?after=<uuid>` cursor with subquery lookup:** fails when the referenced row is purged and does not sort chronologically on UUIDv4 primary keys.
- **Breaking `Vec<T>` JSON responses to `{ data, next_cursor }` immediately:** would break existing web/mobile audit callers; returning `X-Next-Cursor` allows progressive client adoption.
