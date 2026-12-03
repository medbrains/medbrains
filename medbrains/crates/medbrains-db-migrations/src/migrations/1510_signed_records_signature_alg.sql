-- ====================================================================
-- Migration: 1510_signed_records_signature_alg.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Every signature says which algorithm made it (post-quantum plan P3b, #6289).
--
-- Until now a row in signed_records could only be Ed25519, so the table
-- never said so. Post-quantum signatures (ML-DSA-65, then the RFC 10073
-- composite) will sit beside them, and a verifier must know which check to
-- run. The ids are the ones `medbrains_core::signature::SignatureAlg::id`
-- writes; an id the server does not know is refused there, never trusted.
--
-- Every existing row was signed with Ed25519, so the default backfills them;
-- adding a column with a constant default rewrites no rows (PostgreSQL 11+).

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.signed_records
    ADD COLUMN IF NOT EXISTS signature_alg text NOT NULL DEFAULT 'ed25519';

-- NOT VALID: every new or changed row is checked, and the scan of existing
-- rows under the table's exclusive lock is skipped. They all hold 'ed25519',
-- the default above, so there is nothing for a VALIDATE to find.
ALTER TABLE public.signed_records
    DROP CONSTRAINT IF EXISTS signed_records_signature_alg_check;
ALTER TABLE public.signed_records
    ADD CONSTRAINT signed_records_signature_alg_check
    CHECK (signature_alg IN ('ed25519', 'ml-dsa-65', 'mldsa65-ed25519-sha512')) NOT VALID;

COMMENT ON COLUMN public.signed_records.signature_alg IS
    'Algorithm of signature_bytes: ed25519, ml-dsa-65 or mldsa65-ed25519-sha512 (RFC 10073 composite).';
