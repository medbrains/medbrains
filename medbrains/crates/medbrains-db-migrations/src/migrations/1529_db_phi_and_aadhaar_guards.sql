-- ====================================================================
-- Migration: 1529_db_phi_and_aadhaar_guards.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Enforce health-data protection at the PostgreSQL layer (#5968):
-- 1. Reject unmasked 12-digit Aadhaar numbers on employees, patient_identifiers,
--    mrd_birth_register, and consent_signature_metadata via CHECK constraints
--    (NOT VALID + VALIDATE CONSTRAINT so no full-table rewrite lock is taken).
-- 2. Enforce that new/updated psychometric_tests.raw_data_encrypted rows store
--    either the empty default '{}' or a sealed AEAD envelope {"sealed_v1": "..."}
--    (NOT VALID so any legacy rows remain readable without failing migration).
-- 3. Record canonical 'phi:<class>' COMMENT ON COLUMN markers across core PHI
--    columns so automated privacy audits can watch them from pg_description.

SET LOCAL lock_timeout = '5s';

-- Defensively mask any remaining 12-digit Aadhaar values before validating constraints.
UPDATE public.employees
   SET aadhaar_number = 'XXXX-XXXX-' || right(regexp_replace(aadhaar_number, '\D', '', 'g'), 4)
 WHERE aadhaar_number IS NOT NULL
   AND length(regexp_replace(aadhaar_number, '\D', '', 'g')) >= 12;

UPDATE public.patient_identifiers
   SET id_number = 'XXXX-XXXX-' || right(regexp_replace(id_number, '\D', '', 'g'), 4)
 WHERE id_type = 'aadhaar'
   AND id_number IS NOT NULL
   AND length(regexp_replace(id_number, '\D', '', 'g')) >= 12;

ALTER TABLE public.employees
    DROP CONSTRAINT IF EXISTS chk_employees_aadhaar_masked;
ALTER TABLE public.employees
    ADD CONSTRAINT chk_employees_aadhaar_masked
    CHECK (aadhaar_number IS NULL OR length(regexp_replace(aadhaar_number, '\D', '', 'g')) < 12)
    NOT VALID;
ALTER TABLE public.employees VALIDATE CONSTRAINT chk_employees_aadhaar_masked;

ALTER TABLE public.patient_identifiers
    DROP CONSTRAINT IF EXISTS chk_patient_identifiers_aadhaar_masked;
ALTER TABLE public.patient_identifiers
    ADD CONSTRAINT chk_patient_identifiers_aadhaar_masked
    CHECK (id_type <> 'aadhaar' OR length(regexp_replace(COALESCE(id_number, ''), '\D', '', 'g')) < 12)
    NOT VALID;
ALTER TABLE public.patient_identifiers VALIDATE CONSTRAINT chk_patient_identifiers_aadhaar_masked;

ALTER TABLE public.mrd_birth_register
    DROP CONSTRAINT IF EXISTS chk_mrd_birth_register_aadhaar_ref_not_raw;
ALTER TABLE public.mrd_birth_register
    ADD CONSTRAINT chk_mrd_birth_register_aadhaar_ref_not_raw
    CHECK (aadhaar_ref IS NULL OR NOT (aadhaar_ref ~ '^\s*[2-9][0-9]{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}\s*$'))
    NOT VALID;
ALTER TABLE public.mrd_birth_register VALIDATE CONSTRAINT chk_mrd_birth_register_aadhaar_ref_not_raw;

ALTER TABLE public.consent_signature_metadata
    DROP CONSTRAINT IF EXISTS chk_consent_sig_aadhaar_esign_ref_not_raw;
ALTER TABLE public.consent_signature_metadata
    ADD CONSTRAINT chk_consent_sig_aadhaar_esign_ref_not_raw
    CHECK (aadhaar_esign_ref IS NULL OR NOT (aadhaar_esign_ref ~ '^\s*[2-9][0-9]{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}\s*$'))
    NOT VALID;
ALTER TABLE public.consent_signature_metadata VALIDATE CONSTRAINT chk_consent_sig_aadhaar_esign_ref_not_raw;

-- Enforce AEAD-sealed envelope on all future writes to psychometric_tests.raw_data_encrypted.
ALTER TABLE public.psychometric_tests
    DROP CONSTRAINT IF EXISTS chk_psychometric_raw_data_sealed;
ALTER TABLE public.psychometric_tests
    ADD CONSTRAINT chk_psychometric_raw_data_sealed
    CHECK (
        raw_data_encrypted = '{}'::jsonb
        OR (
            jsonb_typeof(raw_data_encrypted) = 'object'
            AND raw_data_encrypted ? 'sealed_v1'
            AND jsonb_typeof(raw_data_encrypted -> 'sealed_v1') = 'string'
        )
    )
    NOT VALID;

-- Record schema-level PHI markers in pg_description for automated privacy checks.
DO $$
DECLARE
    rec record;
BEGIN
    FOR rec IN SELECT * FROM (VALUES
        ('patients', 'first_name', 'phi:identity'),
        ('patients', 'last_name', 'phi:identity'),
        ('patients', 'date_of_birth', 'phi:identity'),
        ('patients', 'phone', 'phi:contact'),
        ('patients', 'email', 'phi:contact'),
        ('patients', 'address', 'phi:contact'),
        ('patients', 'blood_group', 'phi:clinical'),
        ('patient_identifiers', 'id_number', 'phi:government_id'),
        ('employees', 'aadhaar_number', 'phi:government_id'),
        ('psychometric_tests', 'raw_data_encrypted', 'phi:mental_health_sealed'),
        ('clinical_notes', 'content', 'phi:clinical'),
        ('prescriptions', 'notes', 'phi:clinical'),
        ('lab_results', 'value', 'phi:clinical'),
        ('radiology_reports', 'findings', 'phi:clinical'),
        ('ipd_discharge_summaries', 'final_diagnosis', 'phi:clinical'),
        ('mlc_cases', 'examination_findings', 'phi:medico_legal'),
        ('death_records', 'immediate_cause', 'phi:clinical'),
        ('consent_records', 'patient_signature_data', 'phi:biometric_signature'),
        ('psych_assessments', 'mental_status_exam', 'phi:mental_health'),
        ('psych_counseling_sessions', 'session_notes', 'phi:mental_health')
    ) AS c(tbl, col, tag) LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = rec.tbl AND column_name = rec.col
        ) THEN
            EXECUTE format('COMMENT ON COLUMN public.%I.%I IS %L', rec.tbl, rec.col, rec.tag);
        END IF;
    END LOOP;
END
$$;
