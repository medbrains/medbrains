-- ====================================================================
-- Migration: 1531_db_money_check_constraints.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Add non-negative and currency-scale CHECK constraints NOT VALID on core
-- money tables (#5969). Validated in a separate transaction by 1532 so no
-- read/write-blocking ACCESS EXCLUSIVE table scan occurs.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.invoices
    DROP CONSTRAINT IF EXISTS chk_invoices_money_non_negative;
ALTER TABLE public.invoices
    ADD CONSTRAINT chk_invoices_money_non_negative CHECK (
        subtotal >= 0 AND tax_amount >= 0 AND discount_amount >= 0
        AND total_amount >= 0 AND paid_amount >= 0 AND written_off_amount >= 0
        AND exchange_rate > 0
        AND COALESCE(cgst_amount, 0) >= 0 AND COALESCE(sgst_amount, 0) >= 0
        AND COALESCE(igst_amount, 0) >= 0 AND COALESCE(cess_amount, 0) >= 0
        AND (base_total_amount IS NULL OR base_total_amount >= 0)
    ) NOT VALID;

ALTER TABLE public.payments
    DROP CONSTRAINT IF EXISTS chk_payments_amount_positive;
ALTER TABLE public.payments
    ADD CONSTRAINT chk_payments_amount_positive CHECK (amount > 0) NOT VALID;

ALTER TABLE public.refunds
    DROP CONSTRAINT IF EXISTS chk_refunds_amount_positive;
ALTER TABLE public.refunds
    ADD CONSTRAINT chk_refunds_amount_positive CHECK (amount > 0) NOT VALID;

ALTER TABLE public.patient_advances
    DROP CONSTRAINT IF EXISTS chk_patient_advances_money_non_negative;
ALTER TABLE public.patient_advances
    ADD CONSTRAINT chk_patient_advances_money_non_negative CHECK (
        amount >= 0 AND balance >= 0
    ) NOT VALID;

ALTER TABLE public.insurance_claims
    DROP CONSTRAINT IF EXISTS chk_insurance_claims_money_rules;
ALTER TABLE public.insurance_claims
    ADD CONSTRAINT chk_insurance_claims_money_rules CHECK (
        (pre_auth_amount IS NULL OR pre_auth_amount >= 0)
        AND (approved_amount IS NULL OR approved_amount >= 0)
        AND (settled_amount IS NULL OR settled_amount >= 0)
        AND (claim_amount IS NULL OR claim_amount >= 0)
        AND (deductible_amount IS NULL OR deductible_amount >= 0)
        AND (secondary_payout IS NULL OR secondary_payout >= 0)
        AND total_bill_amount >= 0 AND deductions >= 0 AND patient_payable >= 0
        AND total_bill_amount = round(total_bill_amount, 2)
        AND deductions = round(deductions, 2)
        AND patient_payable = round(patient_payable, 2)
    ) NOT VALID;

ALTER TABLE public.pharmacy_pos_sales
    DROP CONSTRAINT IF EXISTS chk_pharmacy_pos_sales_money_non_negative;
ALTER TABLE public.pharmacy_pos_sales
    ADD CONSTRAINT chk_pharmacy_pos_sales_money_non_negative CHECK (
        subtotal >= 0 AND discount_amount >= 0 AND gst_amount >= 0
        AND total_amount >= 0 AND amount_received >= 0 AND change_due >= 0
        AND COALESCE(refund_amount, 0) >= 0
    ) NOT VALID;
