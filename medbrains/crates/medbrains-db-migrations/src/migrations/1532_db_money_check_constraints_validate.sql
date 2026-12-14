-- ====================================================================
-- Migration: 1532_db_money_check_constraints_validate.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Validate money CHECK constraints added NOT VALID in 1531 in a separate
-- transaction so only SHARE UPDATE EXCLUSIVE is held during table scans.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.invoices VALIDATE CONSTRAINT chk_invoices_money_non_negative;
ALTER TABLE public.payments VALIDATE CONSTRAINT chk_payments_amount_positive;
ALTER TABLE public.refunds VALIDATE CONSTRAINT chk_refunds_amount_positive;
ALTER TABLE public.patient_advances VALIDATE CONSTRAINT chk_patient_advances_money_non_negative;
ALTER TABLE public.insurance_claims VALIDATE CONSTRAINT chk_insurance_claims_money_rules;
ALTER TABLE public.pharmacy_pos_sales VALIDATE CONSTRAINT chk_pharmacy_pos_sales_money_non_negative;
