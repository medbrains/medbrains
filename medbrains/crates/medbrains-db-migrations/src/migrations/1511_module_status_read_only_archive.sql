-- ====================================================================
-- Migration: 1511_module_status_read_only_archive.sql
-- RLS-Posture: catalog
-- Tenant-Column: none
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Add lifecycle states `read_only_archive` and `provisioning` to the
-- `module_status` enum (Control Plane Locked Decision #2).
--
-- Disabling or unsubscribing a clinical brick must never delete or hide
-- signed historical records required for Indian statutory retention
-- (Clinical Establishments Act, NABH, MLC, PC-PNDT). `read_only_archive`
-- lets `entitlement.rs::brick_gate` block mutations (POST/PUT/PATCH/DELETE)
-- while keeping GET/HEAD/OPTIONS reads, prints, and statutory exports open.

SET LOCAL lock_timeout = '5s';

ALTER TYPE public.module_status ADD VALUE IF NOT EXISTS 'provisioning' AFTER 'available';
ALTER TYPE public.module_status ADD VALUE IF NOT EXISTS 'read_only_archive' AFTER 'enabled';
