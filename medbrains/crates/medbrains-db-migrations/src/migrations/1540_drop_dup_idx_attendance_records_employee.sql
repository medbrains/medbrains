-- no-transaction
-- ====================================================================
-- Migration: 1540_drop_dup_idx_attendance_records_employee.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: idx_attendance_records_employee (exact duplicate of attendance_records_tenant_id_employee_id_attendance_date_key)
-- ====================================================================
DROP INDEX CONCURRENTLY IF EXISTS public.idx_attendance_records_employee;
