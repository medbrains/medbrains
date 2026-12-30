-- ====================================================================
-- Migration: 1533_clinical_core_foreign_keys.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Phase 1 of #5964: add missing foreign keys NOT VALID on core clinical,
-- emergency, blood-bank, and critical-care tables. Validated in separate
-- transaction by 1534 so no read/write-blocking table scan lock is held.

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.encounter_diagnoses ADD CONSTRAINT fk_encounter_diagnoses_encounter
    FOREIGN KEY (encounter_id) REFERENCES public.encounters(id) NOT VALID;
ALTER TABLE public.encounter_diagnoses ADD CONSTRAINT fk_encounter_diagnoses_tenant
    FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) NOT VALID;
ALTER TABLE public.transfusions ADD CONSTRAINT fk_transfusions_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.death_records ADD CONSTRAINT fk_death_records_patient
    FOREIGN KEY (patient_id) REFERENCES public.patients(id) NOT VALID;
ALTER TABLE public.blood_requests ADD CONSTRAINT fk_blood_requests_patient
    FOREIGN KEY (patient_id) REFERENCES public.patients(id) NOT VALID;
ALTER TABLE public.blood_requests ADD CONSTRAINT fk_blood_requests_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.er_visits ADD CONSTRAINT fk_er_visits_encounter
    FOREIGN KEY (encounter_id) REFERENCES public.encounters(id) NOT VALID;
ALTER TABLE public.er_visits ADD CONSTRAINT fk_er_visits_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.code_blue_events ADD CONSTRAINT fk_code_blue_events_patient
    FOREIGN KEY (patient_id) REFERENCES public.patients(id) NOT VALID;
ALTER TABLE public.code_blue_events ADD CONSTRAINT fk_code_blue_events_encounter
    FOREIGN KEY (encounter_id) REFERENCES public.encounters(id) NOT VALID;
ALTER TABLE public.dnr_orders ADD CONSTRAINT fk_dnr_orders_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.advance_directives ADD CONSTRAINT fk_advance_directives_patient
    FOREIGN KEY (patient_id) REFERENCES public.patients(id) NOT VALID;
ALTER TABLE public.gcs_assessments ADD CONSTRAINT fk_gcs_assessments_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.fall_risk_assessments ADD CONSTRAINT fk_fall_risk_assessments_encounter
    FOREIGN KEY (encounter_id) REFERENCES public.encounters(id) NOT VALID;
ALTER TABLE public.fall_risk_assessments ADD CONSTRAINT fk_fall_risk_assessments_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.fluid_intake ADD CONSTRAINT fk_fluid_intake_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.fluid_output ADD CONSTRAINT fk_fluid_output_admission
    FOREIGN KEY (admission_id) REFERENCES public.admissions(id) NOT VALID;
ALTER TABLE public.diet_orders ADD CONSTRAINT fk_diet_orders_patient
    FOREIGN KEY (patient_id) REFERENCES public.patients(id) NOT VALID;
-- Note: diet_orders.admission_id is currently overloaded by medbrains-order-basket
-- for OPD encounter IDs, so it cannot reference admissions(id) until a dedicated
-- diet_orders.encounter_id column is split out.
