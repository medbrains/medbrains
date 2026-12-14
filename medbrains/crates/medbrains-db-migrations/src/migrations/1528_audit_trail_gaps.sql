-- ====================================================================
-- Migration: 1528_audit_trail_gaps.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Close the three legal audit-trail gaps (#5965):
-- 1. Do not silently skip audit rows when `app.tenant_id` GUC is unset:
--    derive tenant_id from the mutated row (NEW/OLD.tenant_id, or id on
--    tenants) so background jobs, triggers, and direct writes are audited.
-- 2. Do not drop a second change to the same record within 5 seconds
--    under the same correlation_id (also removes the unindexed scan of
--    audit_log on every correlated write).
-- 3. Attach audit_trigger_func to all regulated clinical, statutory,
--    consent, blood-bank, NDPS, death/birth, MLC, PCPNDT, restraint,
--    mental-health, notifiable-disease, and BMW tables that lacked it.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.audit_trigger_func()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $function$
DECLARE
    v_tenant_id   UUID;
    v_user_id     UUID;
    v_ip_address  TEXT;
    v_user_agent  TEXT;
    v_session_id  UUID;
    v_correlation UUID;
    v_old_values  JSONB;
    v_new_values  JSONB;
    v_entity_id   UUID;
    v_row         JSONB;
BEGIN
    BEGIN v_tenant_id := NULLIF(current_setting('app.tenant_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN v_tenant_id := NULL; END;
    BEGIN v_user_id := NULLIF(current_setting('app.user_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN v_user_id := NULL; END;
    BEGIN v_ip_address := NULLIF(current_setting('app.ip_address', true), '');
    EXCEPTION WHEN OTHERS THEN v_ip_address := NULL; END;
    BEGIN v_user_agent := NULLIF(current_setting('app.user_agent', true), '');
    EXCEPTION WHEN OTHERS THEN v_user_agent := NULL; END;
    BEGIN v_session_id := NULLIF(current_setting('app.session_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN v_session_id := NULL; END;
    BEGIN v_correlation := NULLIF(current_setting('app.correlation_id', true), '')::UUID;
    EXCEPTION WHEN OTHERS THEN v_correlation := NULL; END;

    IF TG_OP = 'INSERT' THEN
        v_new_values := to_jsonb(NEW);
    ELSIF TG_OP = 'UPDATE' THEN
        v_old_values := to_jsonb(OLD);
        v_new_values := to_jsonb(NEW);
        IF v_old_values - 'updated_at' = v_new_values - 'updated_at' THEN
            RETURN NEW;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        v_old_values := to_jsonb(OLD);
    END IF;

    v_row := COALESCE(v_new_values, v_old_values);
    BEGIN
        v_entity_id := NULLIF(v_row ->> 'id', '')::UUID;
    EXCEPTION WHEN OTHERS THEN v_entity_id := NULL;
    END;

    -- Fall back to the mutated row's tenant_id (or id on tenants) so writes
    -- without session GUC context are never silently dropped from the audit log.
    IF v_tenant_id IS NULL THEN
        BEGIN
            v_tenant_id := NULLIF(
                v_row ->> CASE WHEN TG_TABLE_NAME = 'tenants' THEN 'id' ELSE 'tenant_id' END,
                ''
            )::UUID;
        EXCEPTION WHEN OTHERS THEN v_tenant_id := NULL;
        END;
    END IF;
    IF v_tenant_id IS NULL THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF NULLIF(current_setting('app.history_import_batch', true), '') IS NOT NULL
       AND EXISTS (
           SELECT 1 FROM public.history_import_batches b
            WHERE b.id = NULLIF(current_setting('app.history_import_batch', true), '')::uuid
              AND b.tenant_id = v_tenant_id
              AND b.status = 'running'
              AND b.import_txid = txid_current()
       ) THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    v_old_values := v_old_values - ARRAY['password_hash', 'mfa_secret', 'mfa_recovery_codes'];
    v_new_values := v_new_values - ARRAY['password_hash', 'mfa_secret', 'mfa_recovery_codes'];

    INSERT INTO public.audit_log (
        tenant_id, user_id, action, entity_type, entity_id,
        old_values, new_values, ip_address, user_agent,
        session_id, correlation_id, hash
    ) VALUES (
        v_tenant_id, v_user_id, TG_OP, TG_TABLE_NAME, v_entity_id,
        v_old_values, v_new_values, v_ip_address, v_user_agent,
        v_session_id, v_correlation, NULL
    );

    RETURN COALESCE(NEW, OLD);
END $function$;

DO $$
DECLARE
    rec record;
    trg text;
BEGIN
    FOR rec IN SELECT * FROM (VALUES
        -- NDPS & statutory registers
        ('pharmacy_ndps_register', 'pharmacy'),
        ('statutory_records', 'compliance'),
        ('nabh_bmw_disposal_log', 'compliance'),
        ('notifiable_disease_reports', 'clinical'),
        ('notifiable_lab_rules', 'clinical'),
        ('notifiable_state_overrides', 'clinical'),
        -- Consents (clinical, DPDP, ABDM, emergency)
        ('consent_records', 'compliance'),
        ('consent_signature_metadata', 'compliance'),
        ('consent_templates', 'compliance'),
        ('procedure_consents', 'clinical'),
        ('ot_emergency_consent_certifications', 'clinical'),
        ('dpdp_consents', 'compliance'),
        ('abdm_consent_requests', 'compliance'),
        ('abdm_consent_artefacts', 'compliance'),
        ('patient_contact_consents', 'compliance'),
        ('mkt_consents', 'compliance'),
        -- Blood bank & transfusions
        ('blood_donors', 'blood_bank'),
        ('blood_units', 'blood_bank'),
        ('blood_components', 'blood_bank'),
        ('blood_requests', 'blood_bank'),
        ('blood_reaction_quarantines', 'blood_bank'),
        ('bb_blood_returns', 'blood_bank'),
        ('crossmatch_requests', 'blood_bank'),
        ('crossmatch_results', 'blood_bank'),
        ('transfusions', 'blood_bank'),
        ('transfusion_records', 'blood_bank'),
        ('transfusion_observations', 'blood_bank'),
        ('nabh_blood_transfusion_reactions', 'blood_bank'),
        -- Death, birth, MLC, DAMA, discharge summaries
        ('death_records', 'clinical'),
        ('death_other_conditions', 'clinical'),
        ('ipd_death_summaries', 'clinical'),
        ('mrd_death_register', 'mrd'),
        ('ipd_birth_records', 'clinical'),
        ('mrd_birth_register', 'mrd'),
        ('mlc_cases', 'emergency'),
        ('mlc_injuries', 'emergency'),
        ('mlc_documents', 'emergency'),
        ('mlc_police_intimations', 'emergency'),
        ('mlc_samples', 'emergency'),
        ('ipd_dama_records', 'ipd'),
        ('ipd_discharge_summaries', 'ipd'),
        ('er_discharge_summaries', 'emergency'),
        -- PCPNDT
        ('pcpndt_forms', 'compliance'),
        ('pcpndt_form_f_compliance', 'compliance'),
        ('pcpndt_equipment', 'compliance'),
        ('pcpndt_inspections', 'compliance'),
        ('pcpndt_procedure_summary', 'compliance'),
        ('pcpndt_qualified_personnel', 'compliance'),
        -- Restraints & Mental Healthcare Act 2017
        ('restraint_documentation', 'clinical'),
        ('restraint_monitoring_events', 'clinical'),
        ('restraint_monitoring_logs', 'clinical'),
        ('psych_seclusion_restraint', 'clinical'),
        ('psych_admissions', 'clinical'),
        ('psych_advance_directives', 'clinical'),
        ('psych_assessments', 'clinical'),
        ('psych_counseling_sessions', 'clinical'),
        ('psych_directive_challenges', 'clinical'),
        ('psych_ect_register', 'clinical'),
        ('psych_mhrb_notifications', 'clinical'),
        ('psych_nominated_representatives', 'clinical'),
        ('psych_patients', 'clinical'),
        ('psych_screenings', 'clinical')
    ) AS t(tbl, area) LOOP
        IF to_regclass('public.' || rec.tbl) IS NOT NULL THEN
            trg := 'trg_audit_' || rec.tbl;
            EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', trg, rec.tbl);
            EXECUTE format(
                'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I '
                'FOR EACH ROW EXECUTE FUNCTION public.audit_trigger_func(%L)',
                trg, rec.tbl, rec.area
            );
        END IF;
    END LOOP;
END
$$;
