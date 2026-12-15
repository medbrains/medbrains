-- ====================================================================
-- Migration: 1546_payment_gateway_approved_amount.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Promote `payment_gateway_transactions.approved_amount` out of JSON `notes`
-- into a typed NUMERIC(12,2) column and add non-negative money CHECK
-- constraints NOT VALID (#5969). Validated in separate transaction by 1547.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.payment_gateway_transactions
    ADD COLUMN IF NOT EXISTS approved_amount NUMERIC(12,2);

UPDATE public.payment_gateway_transactions
   SET approved_amount = (notes->>'approved_amount')::numeric(12,2)
 WHERE approved_amount IS NULL
   AND (notes->>'approved_amount') ~ '^[0-9]+(\.[0-9]{1,2})?$';

ALTER TABLE public.payment_gateway_transactions
    DROP CONSTRAINT IF EXISTS chk_payment_gateway_transactions_money_rules;
ALTER TABLE public.payment_gateway_transactions
    ADD CONSTRAINT chk_payment_gateway_transactions_money_rules CHECK (
        amount >= 0
        AND (approved_amount IS NULL OR approved_amount >= 0)
        AND (refund_amount IS NULL OR refund_amount >= 0)
    ) NOT VALID;
