-- no-transaction
-- ====================================================================
-- Migration: 1519_quality_incidents_source_ref_unique.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Atomic duplicate-incident guard keyed on source_ref (#6016 F2, MB-293).
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_quality_incidents_source_ref_live
    ON public.quality_incidents (tenant_id, incident_type, source_ref)
    WHERE source_ref IS NOT NULL AND deleted_at IS NULL;
