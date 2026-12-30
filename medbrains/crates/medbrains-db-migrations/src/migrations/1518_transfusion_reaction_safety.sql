-- ====================================================================
-- Migration: 1518_transfusion_reaction_safety.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: blood_reaction_quarantines
-- Drops: none
-- ====================================================================
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.quality_incidents ADD COLUMN IF NOT EXISTS source_ref text;
-- Backfill legacy transfusion-reaction incidents before 1519 builds the unique index.
WITH l AS (
    SELECT DISTINCT ON (tenant_id, (regexp_match(description, 'Reaction ([0-9a-f-]{36})\.'))[1])
           id, (regexp_match(description, 'Reaction ([0-9a-f-]{36})\.'))[1] AS ref
      FROM public.quality_incidents
     WHERE incident_type = 'transfusion_reaction' AND source_ref IS NULL AND deleted_at IS NULL
       AND description ~ 'Reaction [0-9a-f-]{36}\.' ORDER BY tenant_id, 2, created_at, id
) UPDATE public.quality_incidents q SET source_ref = l.ref FROM l WHERE q.id = l.id;
ALTER TABLE public.blood_components ADD COLUMN IF NOT EXISTS quarantine_released_at timestamptz;
CREATE TABLE IF NOT EXISTS public.blood_reaction_quarantines (
    tenant_id uuid NOT NULL REFERENCES public.tenants(id),
    reaction_id uuid NOT NULL REFERENCES public.transfusion_records(id),
    component_id uuid NOT NULL REFERENCES public.blood_components(id),
    held_at timestamptz NOT NULL DEFAULT now(), released_at timestamptz, released_by uuid REFERENCES public.users(id),
    PRIMARY KEY (tenant_id, reaction_id, component_id)
);
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_blood_reaction_quarantines_component
    ON public.blood_reaction_quarantines (tenant_id, component_id) WHERE released_at IS NULL;
ALTER TABLE public.blood_reaction_quarantines ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_blood_reaction_quarantines ON public.blood_reaction_quarantines;
CREATE POLICY tenant_isolation_blood_reaction_quarantines ON public.blood_reaction_quarantines
    USING (tenant_id = public.app_current_tenant()) WITH CHECK (tenant_id = public.app_current_tenant());
