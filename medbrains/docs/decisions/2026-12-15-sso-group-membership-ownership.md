---
date: 2026-12-15
title: SSO group re-sync only mutates SSO-sourced access_group_members rows
status: decided
area: authz
---

## What

Restrict `medbrains_db::access_group_tuples::sync_sso_group_memberships` so its `ON CONFLICT (group_id, user_id) DO UPDATE` clause carries `WHERE access_group_members.source = 'sso'`. Add `AND deleted_at IS NULL` to the remaining active-role lookups and updates in `medbrains-setup`.

## Why

Previously, `sync_sso_group_memberships` revived any soft-deleted `access_group_members` row on conflict and flipped its `source` to `'sso'`. When an administrator explicitly removed a manually added group membership (`source = 'manual'`, `deleted_at IS NOT NULL`), the user's next SSO sign-in silently re-added them to the group and claimed ownership as `'sso'` (#5309 L-f). Scoping both `DELETE` and `ON CONFLICT DO UPDATE` strictly to `source = 'sso'` establishes one clear ownership rule: manual rows remain manual (whether active or explicitly removed), and SSO re-sync manages only its own rows.

## Rejected

- Allowing SSO sign-in to revive soft-deleted manual rows and flip `source` to `'sso'`: silently undoes an explicit admin removal on the next sign-in.
- Storing duplicate rows per `(group_id, user_id, source)`: complicates uniqueness, tuple revocation, and UI membership listings without solving explicit manual removal semantics.
