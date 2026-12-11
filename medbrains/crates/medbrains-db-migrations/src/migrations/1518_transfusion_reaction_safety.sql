-- ====================================================================
-- Migration: 1518_transfusion_reaction_safety.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: blood_reaction_quarantines
-- Drops: none
-- ====================================================================
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.quality_incidents ADD COLUMN IF NOT EXISTS source_ref text;
ALTER TABLE public.blood_components ADD COLUMN IF NOT EXISTS quarantine_released_at timestamptz;
CREATE TABLE IF NOT EXISTS public.blood_reaction_quarantines (
    tenant_id uuid NOT NULL REFERENCES public.tenants(id),
    reaction_id uuid NOT NULL REFERENCES public.transfusion_records(id),
    component_id uuid NOT NULL REFERENCES public.blood_components(id),
    held_at timestamptz NOT NULL DEFAULT now(),
    released_at timestamptz,
    released_by uuid REFERENCES public.users(id),
    PRIMARY KEY (tenant_id, reaction_id, component_id)
);
-- Brand-new empty table; zero live rows to lock.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_blood_reaction_quarantines_component
    ON public.blood_reaction_quarantines (tenant_id, component_id) WHERE released_at IS NULL;
ALTER TABLE public.blood_reaction_quarantines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blood_reaction_quarantines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_blood_reaction_quarantines ON public.blood_reaction_quarantines;
CREATE POLICY tenant_isolation_blood_reaction_quarantines ON public.blood_reaction_quarantines
    USING (tenant_id = public.app_current_tenant()) WITH CHECK (tenant_id = public.app_current_tenant());
