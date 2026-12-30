-- ====================================================================
-- Migration: 1536_encounters_facility_id_validate.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Validate encounters.facility_id FK and facility_source CHECK constraints
-- added NOT VALID in 1535 in a separate transaction (SHARE UPDATE EXCLUSIVE).

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.encounters VALIDATE CONSTRAINT fk_encounters_facility;
ALTER TABLE public.encounters VALIDATE CONSTRAINT chk_encounters_facility_source;
ALTER TABLE public.encounters VALIDATE CONSTRAINT chk_encounters_facility_source_pair;
