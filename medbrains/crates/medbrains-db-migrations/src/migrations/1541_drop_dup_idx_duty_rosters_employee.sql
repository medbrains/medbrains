-- no-transaction
-- ====================================================================
-- Migration: 1541_drop_dup_idx_duty_rosters_employee.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: idx_duty_rosters_employee (exact duplicate of duty_rosters_tenant_id_employee_id_roster_date_key)
-- ====================================================================
DROP INDEX CONCURRENTLY IF EXISTS public.idx_duty_rosters_employee;
