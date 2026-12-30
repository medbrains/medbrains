-- ====================================================================
-- Migration: 1526_signable_guard_followups.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Follow-ups from #5259 review (#5263): keep drafter signature when same
-- doctor finalises a discharge summary, clear stale signatures on signed
-- context edits (patients/encounters/admissions/er_visits), and refuse
-- parent-side edits when RLS hides an existing child record.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.signable_edit_guard() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public, pg_catalog AS $$
DECLARE
    v_old       jsonb := to_jsonb(OLD);
    v_new       jsonb := to_jsonb(NEW);
    v_final_col text := TG_ARGV[3];
    v_final_val text := TG_ARGV[4];
    v_edited    boolean := false;
BEGIN
    FOR i IN 5 .. TG_NARGS - 1 LOOP
        IF v_old -> TG_ARGV[i] IS DISTINCT FROM v_new -> TG_ARGV[i] THEN
            IF TG_ARGV[i] = 'verified_by'
               AND TG_TABLE_NAME IN ('ipd_discharge_summaries', 'er_discharge_summaries')
               AND v_old ->> 'verified_by' IS NULL
               AND v_new ->> 'verified_by' = v_old ->> 'prepared_by'
               AND v_new ->> 'prepared_by' IS NOT DISTINCT FROM v_old ->> 'prepared_by' THEN
                CONTINUE;
            END IF;
            v_edited := true;
            EXIT;
        END IF;
    END LOOP;
    IF v_final_col <> '' AND v_old ->> v_final_col = v_final_val
       AND (v_edited OR v_new ->> v_final_col IS DISTINCT FROM v_final_val)
       AND NOT signable_amending() THEN
        RAISE EXCEPTION 'This % is % and can no longer be changed, except by an amendment.',
            replace(TG_ARGV[0], '_', ' '), replace(v_final_val, 'true', 'void')
            USING ERRCODE = 'MB409';
    END IF;
    IF v_edited AND OLD.is_signed AND NEW.is_signed THEN
        NEW.is_signed := false;
        NEW.signed_record_id := NULL;
        PERFORM signable_signature_cleared(NEW.tenant_id, TG_ARGV[1], TG_ARGV[2], NEW.id, OLD.signed_record_id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.signable_hidden_record_exists(
    p_tenant uuid, p_table text, p_col text, p_value uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog AS $$
DECLARE
    v_prev   text := current_setting('app.tenant_id', true);
    v_exists boolean := false;
BEGIN
    IF p_tenant IS NOT NULL THEN PERFORM set_config('app.tenant_id', p_tenant::text, true); END IF;
    IF p_table = 'lab_results' AND p_col = 'order_id' THEN SELECT EXISTS (SELECT 1 FROM public.lab_results WHERE order_id = p_value) INTO v_exists;
    ELSIF p_table = 'radiology_reports' AND p_col = 'order_id' THEN SELECT EXISTS (SELECT 1 FROM public.radiology_reports WHERE order_id = p_value) INTO v_exists;
    ELSIF p_table = 'ot_surgical_safety_checklists' AND p_col = 'booking_id' THEN SELECT EXISTS (SELECT 1 FROM public.ot_surgical_safety_checklists WHERE booking_id = p_value) INTO v_exists;
    ELSIF p_table = 'ot_case_records' AND p_col = 'booking_id' THEN SELECT EXISTS (SELECT 1 FROM public.ot_case_records WHERE booking_id = p_value) INTO v_exists;
    ELSIF p_table = 'ot_anesthesia_records' AND p_col = 'booking_id' THEN SELECT EXISTS (SELECT 1 FROM public.ot_anesthesia_records WHERE booking_id = p_value) INTO v_exists;
    END IF;
    PERFORM set_config('app.tenant_id', COALESCE(v_prev, ''), true);
    RETURN v_exists;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.tenant_id', COALESCE(v_prev, ''), true);
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.signable_hidden_record_exists(uuid, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.signable_hidden_record_exists(uuid, text, text, uuid) TO medbrains_app;

CREATE OR REPLACE FUNCTION public.signable_related_guard() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public, pg_catalog AS $$
DECLARE
    v_old        jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
    v_new        jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
    v_record_t   text := TG_ARGV[4];
    v_record_col text := TG_ARGV[5];
    v_key        text := TG_ARGV[6];
    v_final_col  text := TG_ARGV[7];
    v_final_val  text := TG_ARGV[8];
    v_tenant     uuid := COALESCE((v_new ->> 'tenant_id')::uuid, (v_old ->> 'tenant_id')::uuid);
    v_edited     boolean := TG_OP <> 'UPDATE';
    v_value      uuid;
    v_found      boolean;
    rec          record;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        FOR i IN 9 .. TG_NARGS - 1 LOOP
            IF v_old -> TG_ARGV[i] IS DISTINCT FROM v_new -> TG_ARGV[i] THEN v_edited := true; EXIT; END IF;
        END LOOP;
    END IF;
    IF NOT v_edited THEN RETURN NULL; END IF;
    FOR v_value IN SELECT DISTINCT x FROM unnest(ARRAY[(v_old ->> v_key)::uuid, (v_new ->> v_key)::uuid]) AS x WHERE x IS NOT NULL LOOP
        v_found := false;
        FOR rec IN EXECUTE format('SELECT id, tenant_id, is_signed, signed_record_id, to_jsonb(r) ->> %L AS final_value FROM %I r WHERE %I = $1 FOR UPDATE', v_final_col, v_record_t, v_record_col) USING v_value LOOP
            v_found := true;
            IF v_final_col <> '' AND rec.final_value = v_final_val AND NOT signable_amending() THEN
                RAISE EXCEPTION 'This % is % and can no longer be changed, except by an amendment.', replace(TG_ARGV[0], '_', ' '), v_final_val USING ERRCODE = 'MB409';
            END IF;
            IF rec.is_signed THEN
                EXECUTE format('UPDATE %I SET is_signed = false, signed_record_id = NULL WHERE id = $1', v_record_t) USING rec.id;
                PERFORM signable_signature_cleared(rec.tenant_id, TG_ARGV[2], TG_ARGV[3], rec.id, rec.signed_record_id);
            END IF;
        END LOOP;
        IF NOT v_found AND COALESCE(current_setting('app.allow_physical_delete', true), '') <> 'true'
           AND (v_record_col = 'id' OR public.signable_hidden_record_exists(v_tenant, v_record_t, v_record_col, v_value)) THEN
            RAISE EXCEPTION 'The % this row belongs to cannot be read; refusing the change.', replace(TG_ARGV[0], '_', ' ') USING ERRCODE = 'MB409';
        END IF;
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.signable_clear_matching(
    p_table text, p_action text, p_entity text, p_predicate text, p_id uuid
) RETURNS void LANGUAGE plpgsql SET search_path = public, pg_catalog AS $$
DECLARE rec record;
BEGIN
    FOR rec IN EXECUTE format('SELECT id, tenant_id, signed_record_id FROM %I r WHERE is_signed AND (%s) FOR UPDATE', p_table, p_predicate) USING p_id LOOP
        EXECUTE format('UPDATE %I SET is_signed = false, signed_record_id = NULL WHERE id = $1', p_table) USING rec.id;
        PERFORM public.signable_signature_cleared(rec.tenant_id, p_action, p_entity, rec.id, rec.signed_record_id);
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.signable_context_guard() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public, pg_catalog AS $$
DECLARE
    t record;
BEGIN
    IF TG_TABLE_NAME = 'admissions' THEN
        FOR t IN SELECT * FROM (VALUES
            ('ipd_discharge_summaries', 'ipd.discharge_summary', 'ipd_discharge_summary'),
            ('ipd_medication_administration', 'medication_administration', 'medication_administration'),
            ('transfusions', 'bedside_transfusion', 'bedside_transfusion'),
            ('icu_flowsheets', 'icu_flowsheet', 'icu_flowsheet'),
            ('ipd_dama_records', 'dama_record', 'dama_record'),
            ('ipd_transfer_logs', 'transfer_note', 'transfer_note')
        ) AS v(tbl, act, ent) LOOP
            PERFORM public.signable_clear_matching(t.tbl, t.act, t.ent, 'r.admission_id = $1', NEW.id);
        END LOOP;
    ELSIF TG_TABLE_NAME = 'er_visits' THEN
        PERFORM public.signable_clear_matching('er_triage_assessments', 'er_triage', 'er_triage', 'r.er_visit_id = $1', NEW.id);
        PERFORM public.signable_clear_matching('er_discharge_summaries', 'er_discharge_summary', 'er_discharge_summary', 'r.er_visit_id = $1', NEW.id);
    ELSIF TG_TABLE_NAME = 'encounters' THEN
        PERFORM public.signable_clear_matching('prescriptions', 'prescription', 'prescription', 'r.encounter_id = $1', NEW.id);
        IF OLD.patient_id IS DISTINCT FROM NEW.patient_id THEN
            PERFORM public.signable_clear_matching('vitals', 'vitals', 'vitals', 'r.encounter_id = $1', NEW.id);
        END IF;
    ELSIF TG_TABLE_NAME = 'patients' THEN
        FOR t IN SELECT * FROM (VALUES
            ('prescriptions', 'prescription', 'prescription', 'r.patient_id = $1 OR EXISTS (SELECT 1 FROM encounters e WHERE e.id = r.encounter_id AND e.patient_id = $1)'),
            ('vitals', 'vitals', 'vitals', 'r.patient_id = $1 OR EXISTS (SELECT 1 FROM encounters e WHERE e.id = r.encounter_id AND e.patient_id = $1)'),
            ('order_basket_signatures', 'order_basket', 'order_basket', 'r.patient_id = $1'),
            ('transfusion_records', 'transfusion_record', 'transfusion_record', 'r.patient_id = $1'),
            ('ipd_death_summaries', 'death_certificate', 'death_certificate', 'r.patient_id = $1'),
            ('mlc_cases', 'mlc_report', 'mlc_report', 'r.patient_id = $1'),
            ('referrals', 'referral', 'referral', 'r.patient_id = $1'),
            ('medical_certificates', 'medical_certificate', 'medical_certificate', 'r.patient_id = $1'),
            ('lab_results', 'lab_report', 'lab_report', 'EXISTS (SELECT 1 FROM lab_orders o WHERE o.id = r.order_id AND o.patient_id = $1)'),
            ('radiology_reports', 'radiology_report', 'radiology_report', 'EXISTS (SELECT 1 FROM radiology_orders o WHERE o.id = r.order_id AND o.patient_id = $1)'),
            ('ot_surgical_safety_checklists', 'ot_safety_checklist', 'ot_safety_checklist', 'EXISTS (SELECT 1 FROM ot_bookings b WHERE b.id = r.booking_id AND b.patient_id = $1)'),
            ('ot_case_records', 'operation_note', 'operation_note', 'EXISTS (SELECT 1 FROM ot_bookings b WHERE b.id = r.booking_id AND b.patient_id = $1)'),
            ('ot_anesthesia_records', 'anaesthesia_record', 'anaesthesia_record', 'EXISTS (SELECT 1 FROM ot_bookings b WHERE b.id = r.booking_id AND b.patient_id = $1)'),
            ('ipd_discharge_summaries', 'ipd.discharge_summary', 'ipd_discharge_summary', 'EXISTS (SELECT 1 FROM admissions a WHERE a.id = r.admission_id AND a.patient_id = $1)'),
            ('ipd_medication_administration', 'medication_administration', 'medication_administration', 'EXISTS (SELECT 1 FROM admissions a WHERE a.id = r.admission_id AND a.patient_id = $1)'),
            ('transfusions', 'bedside_transfusion', 'bedside_transfusion', 'EXISTS (SELECT 1 FROM admissions a WHERE a.id = r.admission_id AND a.patient_id = $1)'),
            ('icu_flowsheets', 'icu_flowsheet', 'icu_flowsheet', 'EXISTS (SELECT 1 FROM admissions a WHERE a.id = r.admission_id AND a.patient_id = $1)'),
            ('ipd_dama_records', 'dama_record', 'dama_record', 'EXISTS (SELECT 1 FROM admissions a WHERE a.id = r.admission_id AND a.patient_id = $1)'),
            ('ipd_transfer_logs', 'transfer_note', 'transfer_note', 'EXISTS (SELECT 1 FROM admissions a WHERE a.id = r.admission_id AND a.patient_id = $1)'),
            ('er_triage_assessments', 'er_triage', 'er_triage', 'EXISTS (SELECT 1 FROM er_visits v WHERE v.id = r.er_visit_id AND v.patient_id = $1)'),
            ('er_discharge_summaries', 'er_discharge_summary', 'er_discharge_summary', 'EXISTS (SELECT 1 FROM er_visits v WHERE v.id = r.er_visit_id AND v.patient_id = $1)')
        ) AS v(tbl, act, ent, pred) LOOP
            PERFORM public.signable_clear_matching(t.tbl, t.act, t.ent, t.pred, NEW.id);
        END LOOP;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_admissions_signable_context ON public.admissions;
CREATE TRIGGER trg_admissions_signable_context
    AFTER UPDATE OF admitted_at, admitting_doctor, encounter_id, ip_type, patient_id ON public.admissions
    FOR EACH ROW WHEN (OLD.admitted_at IS DISTINCT FROM NEW.admitted_at OR OLD.admitting_doctor IS DISTINCT FROM NEW.admitting_doctor OR OLD.encounter_id IS DISTINCT FROM NEW.encounter_id OR OLD.ip_type IS DISTINCT FROM NEW.ip_type OR OLD.patient_id IS DISTINCT FROM NEW.patient_id)
    EXECUTE FUNCTION public.signable_context_guard();

DROP TRIGGER IF EXISTS trg_er_visits_signable_context ON public.er_visits;
CREATE TRIGGER trg_er_visits_signable_context
    AFTER UPDATE OF arrival_time, encounter_id, patient_id, visit_number ON public.er_visits
    FOR EACH ROW WHEN (OLD.arrival_time IS DISTINCT FROM NEW.arrival_time OR OLD.encounter_id IS DISTINCT FROM NEW.encounter_id OR OLD.patient_id IS DISTINCT FROM NEW.patient_id OR OLD.visit_number IS DISTINCT FROM NEW.visit_number)
    EXECUTE FUNCTION public.signable_context_guard();

DROP TRIGGER IF EXISTS trg_encounters_signable_context ON public.encounters;
CREATE TRIGGER trg_encounters_signable_context
    AFTER UPDATE OF department_id, doctor_id, encounter_date, encounter_type, patient_id, visit_type ON public.encounters
    FOR EACH ROW WHEN (OLD.department_id IS DISTINCT FROM NEW.department_id OR OLD.doctor_id IS DISTINCT FROM NEW.doctor_id OR OLD.encounter_date IS DISTINCT FROM NEW.encounter_date OR OLD.encounter_type IS DISTINCT FROM NEW.encounter_type OR OLD.patient_id IS DISTINCT FROM NEW.patient_id OR OLD.visit_type IS DISTINCT FROM NEW.visit_type)
    EXECUTE FUNCTION public.signable_context_guard();

DROP TRIGGER IF EXISTS trg_patients_signable_context ON public.patients;
CREATE TRIGGER trg_patients_signable_context
    AFTER UPDATE OF date_of_birth, first_name, gender, last_name, middle_name, prefix, uhid ON public.patients
    FOR EACH ROW WHEN (OLD.date_of_birth IS DISTINCT FROM NEW.date_of_birth OR OLD.first_name IS DISTINCT FROM NEW.first_name OR OLD.gender IS DISTINCT FROM NEW.gender OR OLD.last_name IS DISTINCT FROM NEW.last_name OR OLD.middle_name IS DISTINCT FROM NEW.middle_name OR OLD.prefix IS DISTINCT FROM NEW.prefix OR OLD.uhid IS DISTINCT FROM NEW.uhid)
    EXECUTE FUNCTION public.signable_context_guard();
