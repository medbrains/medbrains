-- ====================================================================
-- Migration: 1535_encounters_facility_id.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- MB-205 (PR 4a): record encounters.facility_id + facility_source and backfill
-- ONLY tenants with exactly one live active clinical facility (never guesses).

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.encounters
    ADD COLUMN IF NOT EXISTS facility_id uuid,
    ADD COLUMN IF NOT EXISTS facility_source text;

ALTER TABLE public.encounters DROP CONSTRAINT IF EXISTS fk_encounters_facility;
ALTER TABLE public.encounters ADD CONSTRAINT fk_encounters_facility
    FOREIGN KEY (facility_id) REFERENCES public.facilities(id) NOT VALID;

ALTER TABLE public.encounters DROP CONSTRAINT IF EXISTS chk_encounters_facility_source;
ALTER TABLE public.encounters ADD CONSTRAINT chk_encounters_facility_source
    CHECK (facility_source IS NULL OR facility_source IN ('recorded', 'backfill_single')) NOT VALID;

ALTER TABLE public.encounters DROP CONSTRAINT IF EXISTS chk_encounters_facility_source_pair;
ALTER TABLE public.encounters ADD CONSTRAINT chk_encounters_facility_source_pair
    CHECK ((facility_id IS NULL) = (facility_source IS NULL)) NOT VALID;

WITH single_facility_tenants AS (
    SELECT tenant_id, (array_agg(id))[1] AS facility_id
      FROM public.facilities
     WHERE deleted_at IS NULL AND is_active = true AND status = 'active'::public.facility_status
       AND facility_type::text IN (
           'main_hospital', 'ayush_hospital', 'dialysis_center', 'trauma_center', 'burn_center',
           'rehabilitation_center', 'palliative_care', 'psychiatric_hospital', 'eye_hospital',
           'maternity_hospital', 'pediatric_hospital', 'cancer_center', 'cardiac_center',
           'neuro_center', 'ortho_center', 'day_care_center', 'diagnostic_center',
           'telemedicine_hub', 'community_health_center', 'primary_health_center',
           'sub_center', 'urban_health_center', 'mobile_health_unit'
       )
     GROUP BY tenant_id
    HAVING count(*) = 1
)
UPDATE public.encounters e
   SET facility_id = s.facility_id, facility_source = 'backfill_single'
  FROM single_facility_tenants s
 WHERE e.tenant_id = s.tenant_id AND e.facility_id IS NULL;
