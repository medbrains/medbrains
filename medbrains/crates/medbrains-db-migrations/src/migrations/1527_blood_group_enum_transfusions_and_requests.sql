-- ====================================================================
-- Migration: 1527_blood_group_enum_transfusions_and_requests.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Align transfusions.blood_group, blood_requests.patient_blood_group, and
-- blood_requests.blood_group with the canonical public.blood_group enum
-- already used by patients, blood_donors, blood_components, and
-- crossmatch_requests (#5963).
--
-- Existing rows are normalized from either label ("O+") or enum ("o_positive")
-- spelling; invalid non-empty text fails the migration explicitly instead of
-- silently corrupting clinical blood-group data. trg_transfusions_signable_edit
-- (1418) watches blood_group and is temporarily dropped and restored verbatim
-- from pg_get_triggerdef(oid), matching migration 1489.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.mb_parse_blood_group_migration(raw text)
RETURNS public.blood_group
LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_catalog AS $$
DECLARE
    cleaned text;
BEGIN
    IF raw IS NULL OR btrim(raw) = '' THEN
        RETURN NULL;
    END IF;
    cleaned := lower(regexp_replace(btrim(raw), '\s+', '', 'g'));
    CASE cleaned
        WHEN 'a+', 'a_positive', 'apos', 'apositive' THEN RETURN 'a_positive'::public.blood_group;
        WHEN 'a-', 'a_negative', 'aneg', 'anegative' THEN RETURN 'a_negative'::public.blood_group;
        WHEN 'b+', 'b_positive', 'bpos', 'bpositive' THEN RETURN 'b_positive'::public.blood_group;
        WHEN 'b-', 'b_negative', 'bneg', 'bnegative' THEN RETURN 'b_negative'::public.blood_group;
        WHEN 'ab+', 'ab_positive', 'abpos', 'abpositive' THEN RETURN 'ab_positive'::public.blood_group;
        WHEN 'ab-', 'ab_negative', 'abneg', 'abnegative' THEN RETURN 'ab_negative'::public.blood_group;
        WHEN 'o+', 'o_positive', 'opos', 'opositive' THEN RETURN 'o_positive'::public.blood_group;
        WHEN 'o-', 'o_negative', 'oneg', 'onegative' THEN RETURN 'o_negative'::public.blood_group;
        WHEN 'unknown', 'u', 'unk' THEN RETURN 'unknown'::public.blood_group;
        ELSE RAISE EXCEPTION 'Unrecognized blood group value: %', raw USING ERRCODE = '22P02';
    END CASE;
END;
$$;

DO $$
DECLARE
    guard text;
BEGIN
    SELECT pg_get_triggerdef(oid) INTO guard FROM pg_trigger
     WHERE tgrelid = 'public.transfusions'::regclass AND tgname = 'trg_transfusions_signable_edit';
    IF guard IS NOT NULL THEN
        DROP TRIGGER trg_transfusions_signable_edit ON public.transfusions;
    END IF;

    ALTER TABLE public.transfusions
        ALTER COLUMN blood_group TYPE public.blood_group
        USING public.mb_parse_blood_group_migration(blood_group::text);

    IF guard IS NOT NULL THEN
        EXECUTE guard;
    END IF;

    ALTER TABLE public.blood_requests
        ALTER COLUMN patient_blood_group TYPE public.blood_group
        USING public.mb_parse_blood_group_migration(patient_blood_group::text),
        ALTER COLUMN blood_group TYPE public.blood_group
        USING public.mb_parse_blood_group_migration(blood_group::text);
END
$$;

DROP FUNCTION public.mb_parse_blood_group_migration(text);
