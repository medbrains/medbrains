-- no-transaction
-- ====================================================================
-- Migration: 1544_drop_dup_idx_ipd_discharge_tat_admission.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: idx_ipd_discharge_tat_admission (exact duplicate of ipd_discharge_tat_log_admission_id_key)
-- ====================================================================
DROP INDEX CONCURRENTLY IF EXISTS public.idx_ipd_discharge_tat_admission;
