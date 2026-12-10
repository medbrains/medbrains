-- ====================================================================
-- Migration: 1516_grant_regulatory_submissions_list.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- MB-235 splits viewing regulatory submissions (`regulatory.submissions.list`)
-- from writing the regulatory calendar (`regulatory.calendar.manage`). Built-in
-- roles receive the new grant from Rust code at start-up; custom (non-system)
-- roles that already hold `regulatory.calendar.manage` need the new read code
-- backfilled once so existing tenants do not lose Submissions tab access.
--
-- Idempotent: skips roles that already hold `regulatory.submissions.list` or
-- whose permissions column is not a JSON array. Bumps `perm_version` for users
-- on updated roles so cached permission sets reload cleanly.

DO $$
BEGIN
    SET LOCAL lock_timeout = '1s';
    IF EXISTS (SELECT 1 FROM tenants) THEN
        WITH granted AS (
            UPDATE roles
               SET permissions = permissions || '["regulatory.submissions.list"]'::jsonb,
                   updated_at = now()
             WHERE NOT is_system
               AND jsonb_typeof(permissions) = 'array'
               AND permissions ? 'regulatory.calendar.manage'
               AND NOT permissions ? 'regulatory.submissions.list'
         RETURNING tenant_id, code
        )
        UPDATE users u
           SET perm_version = u.perm_version + 1
          FROM granted g
         WHERE u.tenant_id = g.tenant_id
           AND u.role::text = g.code;
    END IF;
END
$$;
