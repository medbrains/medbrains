-- no-transaction
-- ====================================================================
-- Migration: 1524_bank_transactions_unique_payment_match.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Fixes #5548: DB-level 1:1 backstop so one payment backs at most one live bank line.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS bank_transactions_one_line_per_payment
    ON public.bank_transactions (tenant_id, matched_payment_id)
    WHERE matched_payment_id IS NOT NULL AND deleted_at IS NULL;
