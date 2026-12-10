-- ====================================================================
-- Migration: 1514_admission_roles.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Admission desk and ward clerical roles (MB-36..MB-39): `ward_secretary`
-- handles ward-level clerical logistics (wristbands, attenders, bed status,
-- transfers, discharge checklist/TAT) and `admission_team` runs central IPD
-- admission intake, bed reservations, deposits, and room-eligibility consent.
-- Alone in this file: new enum values cannot be used in the same transaction
-- that adds them (see 0972).

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'ward_secretary';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'admission_team';
