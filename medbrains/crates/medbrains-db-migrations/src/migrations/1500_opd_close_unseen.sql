-- ====================================================================
-- Migration: 1500_opd_close_unseen.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- A visit the front desk registered and nobody ever called stayed `open`
-- forever: auto-close (1471) only closes visits the doctor called in. A
-- hospital with auto-close on now has OPD close such a visit once its clinic
-- day has ended, as `cancelled` with close_reason 'unseen_day_end', so no
-- screen or report reads it as a consultation that happened.

-- NOT VALID: no scan of the big table under ACCESS EXCLUSIVE; 1501 validates.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.encounters
    DROP CONSTRAINT IF EXISTS encounters_close_reason_check,
    ADD CONSTRAINT encounters_close_reason_check
        CHECK (close_reason IN ('auto_inactivity', 'unseen_day_end')) NOT VALID;
