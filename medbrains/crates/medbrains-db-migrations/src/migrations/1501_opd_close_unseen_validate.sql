-- ====================================================================
-- Migration: 1501_opd_close_unseen_validate.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Validates the close_reason CHECK that 1500 added NOT VALID. Its own
-- transaction: VALIDATE takes SHARE UPDATE EXCLUSIVE, so reads and writes on
-- `encounters` go on while the existing rows are checked.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.encounters VALIDATE CONSTRAINT encounters_close_reason_check;
