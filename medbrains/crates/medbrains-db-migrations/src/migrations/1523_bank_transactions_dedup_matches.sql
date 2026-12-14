-- ====================================================================
-- Migration: 1523_bank_transactions_dedup_matches.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Fixes #5548: before creating the 1:1 partial unique indexes in 1524/1525,
-- safely unmatch any duplicate later bank lines pointing at the same payment
-- or refund (from before #5544). Never deletes a line.

SET LOCAL lock_timeout = '5s';

WITH dup_payments AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY tenant_id, matched_payment_id
               ORDER BY matched_at ASC NULLS LAST, id ASC
           ) AS rn
      FROM public.bank_transactions
     WHERE matched_payment_id IS NOT NULL
       AND deleted_at IS NULL
)
UPDATE public.bank_transactions
   SET recon_status = 'unmatched',
       matched_payment_id = NULL,
       matched_by = NULL,
       matched_at = NULL,
       variance_amount = NULL,
       notes = COALESCE(notes || E'\n', '') || 'Auto-unmatched during #5548 deduplication: duplicate payment match'
 WHERE id IN (SELECT id FROM dup_payments WHERE rn > 1);

WITH dup_refunds AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY tenant_id, matched_refund_id
               ORDER BY matched_at ASC NULLS LAST, id ASC
           ) AS rn
      FROM public.bank_transactions
     WHERE matched_refund_id IS NOT NULL
       AND deleted_at IS NULL
)
UPDATE public.bank_transactions
   SET recon_status = 'unmatched',
       matched_refund_id = NULL,
       matched_by = NULL,
       matched_at = NULL,
       variance_amount = NULL,
       notes = COALESCE(notes || E'\n', '') || 'Auto-unmatched during #5548 deduplication: duplicate refund match'
 WHERE id IN (SELECT id FROM dup_refunds WHERE rn > 1);
