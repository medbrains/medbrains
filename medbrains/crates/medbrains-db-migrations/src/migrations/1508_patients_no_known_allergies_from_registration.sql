-- ====================================================================
-- Migration: 1508_patients_no_known_allergies_from_registration.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- "No known allergies" picked at registration never reached the record.
--
-- Every registration surface (web, the native apps) sends the desk's answer
-- in attributes.allergy_status (and attributes.no_known_allergies), but the
-- create handler did not write patients.no_known_allergies. The column stayed
-- NULL, so the safety strip, the banner and the dispensing check read the
-- patient as "allergies not asked" although the desk had asked.
--
-- The handlers now set the column from the same answer. This backfills the
-- patients registered before that: only where the column is still NULL, so a
-- value a clinician recorded later is never overwritten. "Not asked yet"
-- stays NULL. Runs tenant by tenant under that tenant's own RLS context.

DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT DISTINCT tenant_id FROM public.patients
         WHERE no_known_allergies IS NULL
           AND (attributes->>'allergy_status' IN ('no_known_allergies', 'known_allergies')
                OR attributes->'no_known_allergies' = 'true'::jsonb)
    LOOP
        PERFORM set_config('app.tenant_id', t.tenant_id::text, true);
        UPDATE public.patients
           SET no_known_allergies =
                 CASE WHEN attributes->>'allergy_status' = 'no_known_allergies'
                        OR attributes->'no_known_allergies' = 'true'::jsonb THEN true
                      ELSE false END
         WHERE tenant_id = t.tenant_id
           AND no_known_allergies IS NULL
           AND (attributes->>'allergy_status' IN ('no_known_allergies', 'known_allergies')
                OR attributes->'no_known_allergies' = 'true'::jsonb);
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END $$;
