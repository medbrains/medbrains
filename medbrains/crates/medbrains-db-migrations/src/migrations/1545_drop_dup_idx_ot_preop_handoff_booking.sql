-- no-transaction
-- ====================================================================
-- Migration: 1545_drop_dup_idx_ot_preop_handoff_booking.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: idx_ot_preop_handoff_booking (exact duplicate of ot_preop_handoffs_booking_uniq)
-- ====================================================================
DROP INDEX CONCURRENTLY IF EXISTS public.idx_ot_preop_handoff_booking;
