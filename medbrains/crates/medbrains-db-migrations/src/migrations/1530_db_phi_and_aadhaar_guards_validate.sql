-- ====================================================================
-- Migration: 1530_db_phi_and_aadhaar_guards_validate.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Validate Aadhaar masking CHECK constraints added NOT VALID in 1529
-- in a separate transaction so only SHARE UPDATE EXCLUSIVE is held.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.employees VALIDATE CONSTRAINT chk_employees_aadhaar_masked;
ALTER TABLE public.patient_identifiers VALIDATE CONSTRAINT chk_patient_identifiers_aadhaar_masked;
ALTER TABLE public.mrd_birth_register VALIDATE CONSTRAINT chk_mrd_birth_register_aadhaar_ref_not_raw;
ALTER TABLE public.consent_signature_metadata VALIDATE CONSTRAINT chk_consent_sig_aadhaar_esign_ref_not_raw;
