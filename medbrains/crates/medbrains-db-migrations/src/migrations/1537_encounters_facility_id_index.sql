-- no-transaction
-- ====================================================================
-- Migration: 1537_encounters_facility_id_index.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Index encounters by (tenant_id, facility_id) for per-facility queries
-- and state-rule resolution without blocking live traffic.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_encounters_tenant_facility
    ON public.encounters (tenant_id, facility_id)
    WHERE facility_id IS NOT NULL;
