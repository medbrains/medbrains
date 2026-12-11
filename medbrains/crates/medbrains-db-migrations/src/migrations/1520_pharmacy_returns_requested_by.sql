-- ====================================================================
-- Migration: 1518_pharmacy_returns_requested_by.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Record the requester on pharmacy_returns so process_return can block
-- maker-checker self-approval (M2-2, MB-400).

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.pharmacy_returns
    ADD COLUMN IF NOT EXISTS requested_by uuid;
