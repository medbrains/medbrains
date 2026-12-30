---
date: 2026-12-26
title: Use allowlisted SECURITY DEFINER projection for public DocTalk directory under medbrains_app RLS
status: decided
area: security
---

## What

1. Add migration `1548_public_doctalk_directory_lookup.sql` defining `public.app_list_public_tenant_settings(p_category TEXT, p_key TEXT, p_limit INTEGER)` as `STABLE SECURITY DEFINER SET search_path = public, pg_temp`, executable by `medbrains_app` only (`REVOKE ALL ... FROM PUBLIC`).
2. Inside SQL, hardcode the `(category = 'doctalk', key = 'workspace')` allowlist, exclude inactive/soft-deleted tenants and clinics with `publicEnabled = false`, and project only whitelisted non-PHI fields from `value->'clinic'` via `jsonb_strip_nulls(jsonb_build_object(...))`.
3. Update `medbrains_kernel::config::list_active_tenant_settings` to query `public.app_list_public_tenant_settings($1, $2, $3)` and add a `medbrains_app` integration test in `preauth_request_role_test.rs`.

## Why

- On production `medbrains-app`, the request pool connects as `medbrains_app`, where `tenant_settings` row-level security (`tenant_isolation_tenant_settings`) filters every row by `app_visible_tenants()`. Because `GET /api/public/doctors` is unauthenticated (no `app.tenant_id`), direct queries on `tenant_settings` returned `0` rows even when active clinics were published.
- `doctalk/workspace` stores sibling keys (`visits`, `labs`, `bills`, `pharmacy`, `caseSheets`) alongside `clinic`, and `clinic` itself holds internal keys (`upiId`, `server`, `telehealth`). Projecting only the public directory whitelist inside the `SECURITY DEFINER` function guarantees that PHI and internal clinic keys never cross the PostgreSQL boundary.

## Rejected

- Adding a permissive `CREATE POLICY` on `tenant_settings` for `category = 'doctalk'`: would expose the full `value` JSONB (including PHI siblings like `visits`, `labs`, `bills`, and `caseSheets`) to any unscoped query on `tenant_settings` under `medbrains_app`.
- Granting `EXECUTE` on `app_list_public_tenant_settings` to `PUBLIC`: violates MedBrains' pre-auth lookup invariant tested in `preauth_request_role_test.rs`; only `medbrains_app` needs execute privilege.
