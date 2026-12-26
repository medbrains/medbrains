-- ====================================================================
-- Migration: 1548_public_doctalk_directory_lookup.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Public unauthenticated directory lookup (`GET /api/public/doctors`) runs as
-- `medbrains_app`, where `tenant_settings` row-level security requires an active
-- `app.tenant_id`. Without a tenant context, `tenant_settings` returns 0 rows.
--
-- Instead of widening `tenant_settings` RLS (which holds sibling keys such as
-- visits, labs, bills, and caseSheets inside `doctalk/workspace`), expose one
-- narrowly-scoped `SECURITY DEFINER` function that:
--   1. Hardcodes the `(category = 'doctalk', key = 'workspace')` allowlist.
--   2. Excludes inactive/deleted tenants and clinics with `publicEnabled = false`.
--   3. Projects only whitelisted non-PHI public clinic fields before rows leave
--      PostgreSQL (stripping PHI arrays, UPI IDs, and internal server config).
--   4. Is executable only by `medbrains_app`, never `PUBLIC`.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.app_list_public_tenant_settings(
    p_category TEXT,
    p_key TEXT,
    p_limit INTEGER
)
RETURNS TABLE (
    code TEXT,
    name TEXT,
    city TEXT,
    value JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT t.code,
           t.name,
           t.city,
           jsonb_build_object(
               'clinic',
               jsonb_strip_nulls(jsonb_build_object(
                   'name', ts.value -> 'clinic' -> 'name',
                   'code', ts.value -> 'clinic' -> 'code',
                   'doctor', ts.value -> 'clinic' -> 'doctor',
                   'qualification', ts.value -> 'clinic' -> 'qualification',
                   'regNumber', ts.value -> 'clinic' -> 'regNumber',
                   'reg_number', ts.value -> 'clinic' -> 'reg_number',
                   'specialty', ts.value -> 'clinic' -> 'specialty',
                   'country', ts.value -> 'clinic' -> 'country',
                   'city', ts.value -> 'clinic' -> 'city',
                   'locality', ts.value -> 'clinic' -> 'locality',
                   'postalCode', ts.value -> 'clinic' -> 'postalCode',
                   'postal_code', ts.value -> 'clinic' -> 'postal_code',
                   'address', ts.value -> 'clinic' -> 'address',
                   'phone', ts.value -> 'clinic' -> 'phone',
                   'languages', ts.value -> 'clinic' -> 'languages',
                   'consultFee', ts.value -> 'clinic' -> 'consultFee',
                   'consult_fee', ts.value -> 'clinic' -> 'consult_fee',
                   'opdMorning', ts.value -> 'clinic' -> 'opdMorning',
                   'opd_morning', ts.value -> 'clinic' -> 'opd_morning',
                   'opdEvening', ts.value -> 'clinic' -> 'opdEvening',
                   'opd_evening', ts.value -> 'clinic' -> 'opd_evening',
                   'lat', ts.value -> 'clinic' -> 'lat',
                   'lng', ts.value -> 'clinic' -> 'lng',
                   'publicEnabled', ts.value -> 'clinic' -> 'publicEnabled',
                   'public_enabled', ts.value -> 'clinic' -> 'public_enabled'
               ))
           ) AS value
      FROM public.tenant_settings ts
      JOIN public.tenants t ON t.id = ts.tenant_id
     WHERE p_category = 'doctalk'
       AND p_key = 'workspace'
       AND ts.category = 'doctalk'
       AND ts.key = 'workspace'
       AND ts.deleted_at IS NULL
       AND t.is_active = true
       AND t.deleted_at IS NULL
       AND jsonb_typeof(ts.value -> 'clinic') = 'object'
       AND COALESCE(
               CASE WHEN ts.value -> 'clinic' ->> 'publicEnabled' IN ('true', 'false')
                    THEN (ts.value -> 'clinic' ->> 'publicEnabled')::boolean END,
               CASE WHEN ts.value -> 'clinic' ->> 'public_enabled' IN ('true', 'false')
                    THEN (ts.value -> 'clinic' ->> 'public_enabled')::boolean END,
               true
           ) = true
     ORDER BY ts.updated_at DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 200);
$$;

COMMENT ON FUNCTION public.app_list_public_tenant_settings(TEXT, TEXT, INTEGER) IS
    'Pre-auth public directory lookup for active clinics under medbrains_app RLS. '
    'Hardcodes the doctalk/workspace allowlist and projects only non-PHI clinic fields.';

REVOKE ALL ON FUNCTION public.app_list_public_tenant_settings(TEXT, TEXT, INTEGER) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medbrains_app') THEN
        GRANT EXECUTE ON FUNCTION public.app_list_public_tenant_settings(TEXT, TEXT, INTEGER)
            TO medbrains_app;
    END IF;
END $$;
