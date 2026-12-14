-- ====================================================================
-- Migration: 1534_clinical_core_foreign_keys_validate.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Report any orphan clinical references before validating the NOT VALID
-- foreign keys added in 1533 (separate transaction: SHARE UPDATE EXCLUSIVE).

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    rec RECORD;
    orphans BIGINT;
BEGIN
    FOR rec IN SELECT * FROM (VALUES
        ('encounter_diagnoses', 'encounter_id', 'encounters'),
        ('encounter_diagnoses', 'tenant_id', 'tenants'),
        ('transfusions', 'admission_id', 'admissions'),
        ('death_records', 'patient_id', 'patients'),
        ('blood_requests', 'patient_id', 'patients'),
        ('blood_requests', 'admission_id', 'admissions'),
        ('er_visits', 'encounter_id', 'encounters'),
        ('er_visits', 'admission_id', 'admissions'),
        ('code_blue_events', 'patient_id', 'patients'),
        ('code_blue_events', 'encounter_id', 'encounters'),
        ('dnr_orders', 'admission_id', 'admissions'),
        ('advance_directives', 'patient_id', 'patients'),
        ('gcs_assessments', 'admission_id', 'admissions'),
        ('fall_risk_assessments', 'encounter_id', 'encounters'),
        ('fall_risk_assessments', 'admission_id', 'admissions'),
        ('fluid_intake', 'admission_id', 'admissions'),
        ('fluid_output', 'admission_id', 'admissions'),
        ('diet_orders', 'patient_id', 'patients'),
        ('diet_orders', 'admission_id', 'admissions')
    ) AS t(tbl, col, ref_tbl) LOOP
        EXECUTE format(
            'SELECT count(*) FROM public.%I c WHERE c.%I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.%I p WHERE p.id = c.%I)',
            rec.tbl, rec.col, rec.ref_tbl, rec.col
        ) INTO orphans;
        IF orphans > 0 THEN
            RAISE NOTICE 'Orphan clinical FK rows: %.% -> %: % rows', rec.tbl, rec.col, rec.ref_tbl, orphans;
        END IF;
    END LOOP;
END $$;

ALTER TABLE public.encounter_diagnoses VALIDATE CONSTRAINT fk_encounter_diagnoses_encounter;
ALTER TABLE public.encounter_diagnoses VALIDATE CONSTRAINT fk_encounter_diagnoses_tenant;
ALTER TABLE public.transfusions VALIDATE CONSTRAINT fk_transfusions_admission;
ALTER TABLE public.death_records VALIDATE CONSTRAINT fk_death_records_patient;
ALTER TABLE public.blood_requests VALIDATE CONSTRAINT fk_blood_requests_patient;
ALTER TABLE public.blood_requests VALIDATE CONSTRAINT fk_blood_requests_admission;
ALTER TABLE public.er_visits VALIDATE CONSTRAINT fk_er_visits_encounter;
ALTER TABLE public.er_visits VALIDATE CONSTRAINT fk_er_visits_admission;
ALTER TABLE public.code_blue_events VALIDATE CONSTRAINT fk_code_blue_events_patient;
ALTER TABLE public.code_blue_events VALIDATE CONSTRAINT fk_code_blue_events_encounter;
ALTER TABLE public.dnr_orders VALIDATE CONSTRAINT fk_dnr_orders_admission;
ALTER TABLE public.advance_directives VALIDATE CONSTRAINT fk_advance_directives_patient;
ALTER TABLE public.gcs_assessments VALIDATE CONSTRAINT fk_gcs_assessments_admission;
ALTER TABLE public.fall_risk_assessments VALIDATE CONSTRAINT fk_fall_risk_assessments_encounter;
ALTER TABLE public.fall_risk_assessments VALIDATE CONSTRAINT fk_fall_risk_assessments_admission;
ALTER TABLE public.fluid_intake VALIDATE CONSTRAINT fk_fluid_intake_admission;
ALTER TABLE public.fluid_output VALIDATE CONSTRAINT fk_fluid_output_admission;
ALTER TABLE public.diet_orders VALIDATE CONSTRAINT fk_diet_orders_patient;
ALTER TABLE public.diet_orders VALIDATE CONSTRAINT fk_diet_orders_admission;
