-- ====================================================================
-- Migration: 1547_payment_gateway_approved_amount_validate.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Validate the NOT VALID money CHECK constraint added in 1546 (#5969) in a
-- separate transaction (SHARE UPDATE EXCLUSIVE lock).

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.payment_gateway_transactions
    VALIDATE CONSTRAINT chk_payment_gateway_transactions_money_rules;
