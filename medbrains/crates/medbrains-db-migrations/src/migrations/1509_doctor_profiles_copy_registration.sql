-- ====================================================================
-- Migration: 1509_doctor_profiles_copy_registration.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- The registration number typed when a doctor user is created reaches the
-- doctor's profile.
--
-- 1215 made a profile for every doctor account but copied only the name and
-- specialisation. The NMC/MCI number and qualification the admin typed on
-- "Create doctor user" stayed on `users` (medical_registration_number,
-- qualification), the profile showed "Registration missing", and nothing on
-- the Doctors page could carry them across: the user was already linked, so
-- the Add-doctor form showed it disabled.
--
-- ensure_doctor_profile now copies both, and fills them into an existing
-- profile only where the profile's own value is empty, so a number corrected
-- on the Doctors page is never overwritten. The trigger also runs when either
-- column changes on the user. Every doctor is run through it once, which
-- backfills the profiles made before this.

-- The trigger swap locks `users` briefly; never wait behind a long transaction.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION ensure_doctor_profile(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    u record;
    prev text := current_setting('app.tenant_id', true);
BEGIN
    SELECT id, tenant_id, full_name, specialization, is_active,
           NULLIF(btrim(medical_registration_number), '') AS reg_no,
           NULLIF(btrim(qualification), '') AS qualification
      INTO u
      FROM users
     WHERE id = p_user AND role = 'doctor' AND deleted_at IS NULL;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    PERFORM set_config('app.tenant_id', u.tenant_id::text, true);
    INSERT INTO doctor_profiles (tenant_id, user_id, display_name, subspecialty, is_active,
                                 mci_number, qualification_string)
    VALUES (u.tenant_id, u.id, u.full_name, NULLIF(btrim(u.specialization), ''), u.is_active,
            u.reg_no, u.qualification)
    ON CONFLICT (tenant_id, user_id) DO UPDATE
       SET mci_number = COALESCE(NULLIF(btrim(doctor_profiles.mci_number), ''),
                                 EXCLUDED.mci_number),
           qualification_string = COALESCE(NULLIF(btrim(doctor_profiles.qualification_string), ''),
                                           EXCLUDED.qualification_string),
           updated_at = now()
     WHERE (EXCLUDED.mci_number IS NOT NULL
            AND NULLIF(btrim(doctor_profiles.mci_number), '') IS NULL)
        OR (EXCLUDED.qualification_string IS NOT NULL
            AND NULLIF(btrim(doctor_profiles.qualification_string), '') IS NULL);
    PERFORM set_config('app.tenant_id', COALESCE(prev, ''), true);
END;
$$;

REVOKE ALL ON FUNCTION ensure_doctor_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ensure_doctor_profile(uuid) TO medbrains_app;

DROP TRIGGER IF EXISTS trg_users_doctor_profile ON users;
CREATE TRIGGER trg_users_doctor_profile
    AFTER INSERT OR UPDATE OF role, medical_registration_number, qualification ON users
    FOR EACH ROW EXECUTE FUNCTION trg_users_ensure_doctor_profile();

SELECT ensure_doctor_profile(id) FROM users WHERE role = 'doctor' AND deleted_at IS NULL;
