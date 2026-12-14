-- no-transaction
-- ====================================================================
-- Migration: 1542_drop_dup_idx_ipd_discharge_summaries_admission.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: idx_ipd_discharge_summaries_admission (exact duplicate of ipd_discharge_summaries_admission_id_key)
-- ====================================================================
DROP INDEX CONCURRENTLY IF EXISTS public.idx_ipd_discharge_summaries_admission;
